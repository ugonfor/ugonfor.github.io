"""Exploratory one-at-a-time replacements using the locked primary experiment.

The charts highlight the biggest rise (8) and drop (4) identified from the main
test table. We measure all ten labels, never choose images using the results,
and report this separately from the original evaluation. An add score is the
hybrid minus the representative baseline. A remove score is the full distilled
set minus a hybrid with one representative restored.
"""

import sys
import time
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
import importlib.util
import json
import multiprocessing as mp
import os
import hashlib

HERE = Path(__file__).resolve().parent
primary = Path(
    os.environ.get("MNIST_PRIMARY", HERE.parents[1] / "mnist-training-bytes")
)
spec = importlib.util.spec_from_file_location("mnist_core", primary / "run.py")
main = importlib.util.module_from_spec(spec)
spec.loader.exec_module(main)
np, t = main.np, main.t


def job(job_id):
    mode, seed, digit, smoke = job_id
    root = HERE / "raw" / mode / str(seed)
    if not smoke:
        root.mkdir(parents=True, exist_ok=True)
    tick = time.monotonic()
    inp = []
    for typ in ["near", "distill"]:
        c = main.saved(typ, 1, seed)
        inp.append(main.unpack(c)[0])
    n, d = inp
    mask = n.clone() if mode == "add" else d.clone()
    mask[digit] = d[digit] if mode == "add" else n[digit]
    changed = t.where((mask != (n if mode == "add" else d)).flatten(1).any(1))[
        0
    ].tolist()
    assert changed in ([], [digit])
    image = main.pack(mask, t.arange(10))
    assert len(image) == 345
    if smoke:
        x, y = main.read("train")
        ev = main.preprocess(x[:100]), y[:100]
        main.train(main.unpack(image), ev, seed, 12, "all", steps=2)
        return
    x, y = main.read("test")
    ev = main.preprocess(x), y
    meta, probs, model = main.train(
        main.unpack(image), ev, seed, 12, "all", checkpoints=True
    )
    ref = "near" if mode == "add" else "distill"
    baseline = json.loads(
        (main.OUT / ref / str(seed) / "observations.json").read_text()
    )["rows"]["1"]
    assert meta["initial"] == baseline["initial"]
    shift = {
        str(j): (1 if mode == "add" else -1)
        * (meta["trajectory"][str(j)] - baseline["trajectory"][str(j)])
        for j in main.TRACE
    }
    main.dump_preds(root, f"d{digit}", probs)
    (root / f"d{digit}.py").write_bytes(image)
    row = dict(
        mode=mode,
        seed=seed,
        digit=digit,
        correct_delta=shift,
        stats=meta,
        seconds=time.monotonic() - tick,
        input_sha256=main.sha(image),
        source_sha256=main.sha(Path(__file__).read_bytes()),
    )
    main.write_json(root / f"d{digit}.json", row)
    return row


if __name__ == "__main__":
    main.check_data()
    if "--smoke" in sys.argv:
        job(("add", 1103, 8, True))
        job(("remove", 1103, 4, True))
        print("OK")
        sys.exit(0)
    s = json.load(sys.stdin)
    p = s["params"]
    mode = s["id"]
    assert main.sha((primary / "run.py").read_bytes()) == p["primary_sha"]
    assert p["seeds"] == main.SEEDS and p["steps"] == main.STEPS
    assert mode in ["add", "remove"] and p["digits"] == list(range(10))
    tasks = [(mode, a, d, False) for a in p["seeds"] for d in p["digits"]]
    with ProcessPoolExecutor(
        max_workers=int(os.environ.get("SWAP_WORKERS", 2)),
        mp_context=mp.get_context("spawn"),
    ) as pool:
        rows = []
        for row in pool.map(job, tasks):
            rows.append(row)
            if len(rows) % 10 == 0:
                print(mode, len(rows), file=sys.stderr, flush=True)
    keys = {}
    for d in p["highlight"]:
        vals = [r for r in rows if r["digit"] == d]
        assert len(vals) == 5
        keys[f"d{d}"] = [
            [j, sum(r["correct_delta"][str(j)] for r in vals) / 500] for j in main.TRACE
        ]
    print(json.dumps({"points": {str(s["figures"][0]): keys}}))
