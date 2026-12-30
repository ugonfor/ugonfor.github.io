"""Train fresh students from locked training files. One measurement per paired seed."""

import os, sys, json, time, platform, multiprocessing
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from functools import cache
import learner as c
from learner import np, t
import wire

ROOT = Path(__file__).resolve().parent
RAW = Path(os.environ.get("BITS_RAW", ROOT / "raw")).resolve()
PLAN = json.loads((ROOT / "plan.json").read_text())
P = PLAN["runs"][0]["params"]
FILES = P["files"]


def digest(f):
    return c.sha(f.read_bytes())


def checks():
    for key, h in P["hashes"].items():
        assert digest(ROOT / key) == h, key
    assert P["dataset"] == c.DIGEST
    assert (
        P["width"] == 12
        and P["batch"] == c.BATCH == 64
        and P["steps"] == c.STEPS == 1000
    )
    assert P["trace"] == c.TRACE
    for key in FILES:
        small(key)
    c.check_data()


@cache
def small(key):
    settings = FILES[key]
    data = (ROOT / "inputs" / f"{key}.bin").read_bytes()
    assert len(data) == settings["bytes"]
    if settings["type"] == "path":
        x = wire.decode(data)
        assert sum(map(len, wire.unpack(data))) == settings["vertices"]
        src = wire.program(data)
    else:
        h, w = settings["shape"]
        x = wire.pixels(data, h, w)
        if (h, w) == (12, 12):
            src = c.pack(t.from_numpy(x)[:, None].float(), t.arange(10))
        else:
            src = wire.pixel_program(data, h, w)
    assert (
        src == (ROOT / "inputs" / f"{key}.py").read_bytes()
        and len(src) == settings["source"]
    )
    env = {}
    exec(compile(src, "examples.py", "exec"), env)
    assert x.shape == (10, 12, 12) and np.array_equal(env["x"], x)
    assert (
        np.array_equal(env["y"], np.arange(10))
        and np.isfinite(x).all()
        and x.min() >= 0
        and x.max() <= 1
    )
    return t.from_numpy(x.copy())[:, None].float(), t.arange(10)


@cache
def data(split):
    x, y = c.read(split)
    return c.preprocess(x), y


def student(task):
    key, seed = task
    start = time.monotonic()
    setting = "none" if key == "plain" else "all"
    training = (
        data("train") if key == "full" else small(P["focus"] if key == "plain" else key)
    )
    run, pred, _ = c.train(training, data("test"), seed, 12, setting, checkpoints=True)
    assert list(run["trajectory"]) == list(map(str, c.TRACE))
    blob = b"".join(pred[str(step)].tobytes() for step in c.TRACE)
    assert len(blob) == len(c.TRACE) * 10000
    dest = RAW / str(seed)
    dest.mkdir(parents=True, exist_ok=True)
    with (dest / f"{key}.u8").open("xb") as f:
        f.write(blob)
    return dict(
        seed=seed,
        key=key,
        augmentation=setting,
        sha256=c.sha(blob),
        seconds=time.monotonic() - start,
        **run,
    )


def mean(records, key, step):
    a = [r["trajectory"][str(step)] for r in records if r["key"] == key]
    assert len(a) == len(P["seeds"])
    return sum(a) / (100 * len(a))


def points(records):
    first = {}
    for k in ["path", "raster", "center"]:
        pairs = sorted(
            [v["bytes"], mean(records, key, 1000)]
            for key, v in FILES.items()
            if v["type"] == k
        )
        assert len({x for x, y in pairs}) == len(pairs)
        first[k] = pairs
    second = {
        k: [[step, mean(records, k, step)] for step in c.TRACE]
        for k in (P["focus"], "plain", "full", "r180")
    }
    return {"1": first, "2": second}


def smoke():
    checks()
    g = np.random.default_rng(431)
    for n in range(2, 9):
        for _ in range(35):
            paths = [
                g.choice(64, n if i == 0 else g.integers(2, 9), replace=False).tolist()
                for i in range(10)
            ]
            msg = wire.pack(paths)
            assert wire.unpack(msg) == [wire.canonical(row) for row in paths]
            assert msg == wire.pack([row[::-1] for row in paths])
    x, y = data("train")
    res, pred, _ = c.train(
        small(P["focus"]), (x[:100], y[:100]), 455, 12, "all", steps=2
    )
    assert res["state_bytes"] == 20072 and len(pred["2"]) == 100
    print(
        "Verified binary formats, source equivalents, 245 path messages and a two-update training-only run."
    )


def run(spec):
    assert spec == PLAN["runs"][0]
    checks()
    tasks = [(k, s) for k in list(FILES) + ["full", "plain"] for s in P["seeds"]]
    RAW.mkdir(parents=True, exist_ok=True)
    if any(RAW.iterdir()):
        raise ValueError("Use a new output directory.")
    meta = dict(
        start=c.now(),
        python=platform.python_version(),
        numpy=np.__version__,
        scipy=c.scipy.__version__,
        torch=t.__version__,
        machine=platform.machine(),
        os=platform.system(),
        release=platform.release(),
        workers=c.WORKERS,
        threads=t.get_num_threads(),
        device="cpu",
        dataset=c.DIGEST,
    )
    c.write_json(RAW / "env.json", meta)
    rows = []
    with ProcessPoolExecutor(
        max_workers=c.WORKERS, mp_context=multiprocessing.get_context("spawn")
    ) as pool:
        with (RAW / "observations.jsonl").open("x") as f:
            for rec in pool.map(student, tasks):
                rows.append(rec)
                print(json.dumps(rec, allow_nan=False), file=f, flush=True)
                if len(rows) % len(P["seeds"]) == 0:
                    print(
                        f"{len(rows)}/{len(tasks)} {rec['key']} done",
                        file=sys.stderr,
                        flush=True,
                    )
    for seed in P["seeds"]:
        assert len({r["initial"] for r in rows if r["seed"] == seed}) == 1
    return dict(points=points(rows))


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run with assertions enabled.")
    if "--smoke" in sys.argv:
        smoke()
    elif "--replay" in sys.argv:
        print(json.dumps(run(PLAN["runs"][0])))
    else:
        print(json.dumps(run(json.load(sys.stdin)), allow_nan=False))
