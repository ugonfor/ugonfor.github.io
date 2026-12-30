"""Paired repeat on fresh synthesis and training seeds. One skill run supplies both questions."""

from pathlib import Path
import json, os, sys, importlib.util, multiprocessing as mp, time, tempfile
from concurrent.futures import ProcessPoolExecutor

HERE = Path(__file__).resolve().parent
PACKED = HERE.parents[1] / "packed" / "mnist-packed-cnn"
sys.path.insert(0, str(PACKED))
spec = importlib.util.spec_from_file_location("packed_method", PACKED / "run.py")
student = importlib.util.module_from_spec(spec)
spec.loader.exec_module(student)
c = student.core
t, np = c.t, c.np
SEEDS = list(range(7001, 7033))
BITS = [2, 4]
FILES = ["full", "real100", "dist100", "real10", "dist10"]


def run_pair(pair):
    seed, small = pair
    tic = time.monotonic()
    raw, y = c.read("train")
    if small:
        data = c.preprocess(raw[:5000]), y[:5000]
        u, labels = raw[5000:5050], y[5000:5050]
        temp = tempfile.TemporaryDirectory()
        loc = Path(temp.name)
    else:
        data = c.preprocess(raw), y
        u, labels = c.read("test")
        loc = HERE / "raw" / str(seed)
        loc.mkdir(parents=True, exist_ok=True)
    samples = {"full": data}
    files = {"full": c.DIGEST}
    made = {}
    for k in [1, 10]:
        start = time.monotonic()
        first, rep = c.make(data, "near", k, seed, small)
        last, ed = c.make(data, "distill", k, seed, small)
        assert rep["ids"] == ed["ids"] and c.sha(first) == ed["initial_sha"]
        assert len(first) == len(last) == 120 + k * 225
        made[str(k)] = dict(
            ids=ed["ids"],
            changed=ed["changed"],
            groups=ed["group_n"],
            duration=time.monotonic() - start,
        )
        for name, payload in [("real", first), ("dist", last)]:
            key = name + str(10 * k)
            path = loc / (key + ".py")
            path.write_bytes(payload)
            files[key] = c.sha(payload)
            samples[key] = c.unpack(path.read_bytes())
    records = {}
    ref = None
    for key in FILES:
        runs = {}
        for bits in BITS:
            now = time.monotonic()
            net, initial = student.fit(
                samples[key], seed, bits, 3 if small else 1000, 1 if small else 200
            )
            if ref is None:
                ref = initial
            assert ref == initial
            binary = student.pack(net, bits)
            base = loc / f"{key}-{bits}"
            binfile = base.with_suffix(".bin")
            binfile.write_bytes(binary)
            p = student.tiny.predict(u, binfile)
            assert len(p) == len(labels) and int(p.max()) < 10
            base.with_suffix(".u8").write_bytes(p.tobytes())
            runs[str(bits)] = dict(
                bytes=binfile.stat().st_size,
                model_sha=c.sha(binary),
                correct=int((p == labels.numpy()).sum()),
                seconds=time.monotonic() - now,
            )
        records[key] = runs
    result = dict(
        seed=seed,
        initial=ref,
        files=files,
        made=made,
        records=records,
        seconds=time.monotonic() - tic,
        source=c.sha(Path(__file__).read_bytes()),
    )
    c.write_json(loc / "observations.json", result)
    if small:
        temp.cleanup()
    return result


if __name__ == "__main__":
    c.check_data()
    if "--smoke" in sys.argv:
        run_pair((8066, True))
        print("OK. Ten encodes and predictions on held-out training examples.")
        sys.exit(0)
    run = json.load(sys.stdin)
    p = run["params"]
    assert (
        p["seeds"] == SEEDS
        and p["bits"] == BITS
        and p["steps"] == 1000
        and p["warmup"] == 200
    )
    assert p["input"] == c.DIGEST
    assert p["synthesis"] == c.sha(Path(c.__file__).read_bytes())
    assert p["trainer"] == c.sha(Path(student.__file__).read_bytes())
    assert p["decoder"] == c.sha(Path(student.tiny.__file__).read_bytes())
    count = int(os.environ.get("REPEAT_WORKERS", "4"))
    result = []
    with ProcessPoolExecutor(
        max_workers=count, mp_context=mp.get_context("spawn")
    ) as pool:
        for i, r in enumerate(pool.map(run_pair, [(s, False) for s in SEEDS])):
            result.append(r)
            print(i + 1, "of", len(SEEDS), "paired seeds", file=sys.stderr, flush=True)

    def series(key):
        return [
            [
                result[0]["records"][key][str(b)]["bytes"],
                sum(r["records"][key][str(b)]["correct"] for r in result)
                / (len(SEEDS) * 100),
            ]
            for b in BITS
        ]

    points = {
        "1": {k: series(k) for k in FILES[:3]},
        "2": {k: series(k) for k in FILES[3:]},
    }
    print(json.dumps(dict(points=points)))
