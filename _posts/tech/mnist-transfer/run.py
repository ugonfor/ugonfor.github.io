"""Measure reuse of immutable MNIST files across five architectures."""

import os, sys, json, time, multiprocessing, platform
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from functools import lru_cache
import students as m
from students import t, np, base as c
import wire

HOME = Path(__file__).resolve().parent
RAW = Path(os.environ.get("REUSE_RAW", HOME / "raw")).resolve()
PLAN = json.loads((HOME / "plan.json").read_text())
TASK = PLAN["runs"][0]
P = TASK["params"]
ARCHS = P["architectures"]
SEEDS = P["seeds"]
FILES = P["files"]
KEYS = P["unique"]


def check():
    assert ARCHS == list(m.ARCHS)
    assert c.DIGEST == P["dataset"] and P["steps"] == c.STEPS and P["batch"] == c.BATCH
    assert c.TRACE == P["trace"]
    for f, d in P["hashes"].items():
        assert c.sha((HOME / f).read_bytes()) == d, f
    assert set(KEYS) == set(P["alias"].values())
    for k in FILES:
        small(k)
    c.check_data()


@lru_cache(None)
def small(key):
    spec = FILES[key]
    data = (HOME / spec["name"]).read_bytes()
    assert len(data) == spec["bytes"] and c.sha(data) == spec["sha"]
    if spec["type"] == "path":
        a = wire.decode(data)
        src = wire.program(data)
        assert wire.pack(wire.unpack(data)) == data
    else:
        a = wire.pixels(data, 10, 6)
        src = wire.pixel_program(data, 10, 6)
    assert src == (HOME / spec["name"]).with_suffix(".py").read_bytes()
    env = {}
    exec(compile(src, "verified_example.py", "exec"), env)
    assert np.array_equal(a, env["x"]) and np.array_equal(np.arange(10), env["y"])
    return t.from_numpy(a)[:, None].float(), t.arange(10)


@lru_cache(None)
def data(split):
    x, y = c.read(split)
    return c.preprocess(x), y


def fit(args):
    arch, k, seed = args
    start = time.monotonic()
    d = data("train") if k == "full" else small("p54" if k == "bare" else k)
    mode = "none" if k == "bare" else "all"
    meta, y, _ = m.student(
        arch, d, data("test"), seed, mode, steps=c.STEPS, checkpoints=c.TRACE
    )
    b = b"".join(y[str(j)].tobytes() for j in c.TRACE)
    assert len(b) == 70000 and meta["params"] == P["params_by_arch"][arch]
    dest = RAW / arch / str(seed)
    dest.mkdir(exist_ok=True, parents=True)
    with (dest / (k + ".u8")).open("xb") as f:
        f.write(b)
    return dict(
        key=k, elapsed=time.monotonic() - start, sha=c.sha(b), augment=mode, **meta
    )


def points(rows):
    obs = {(r["architecture"], r["key"], r["seed"]): r for r in rows}

    def acc(a, k, step=1000):
        return sum(obs[a, P["alias"][k], s]["trajectory"][str(step)] for s in SEEDS) / (
            len(SEEDS) * 100
        )

    res = {"1": {}, "2": {}, "3": {}}
    for a in ARCHS:
        res["1"][a] = [[FILES[k]["bytes"], acc(a, k)] for k in P["stroke_keys"]]
        res["2"][a] = [
            [step, acc(a, "full", step) - acc(a, "p54", step)] for step in c.TRACE
        ]
    for name, (arch, key) in P["specialization"].items():
        res["3"][name] = [[j, acc(arch, key, j)] for j in c.TRACE]
    return res


def run(task):
    assert task == TASK
    check()
    if RAW.is_dir() and any(RAW.iterdir()):
        raise ValueError("Choose an empty directory.")
    RAW.mkdir(parents=True, exist_ok=True)
    c.write_json(
        RAW / "env.json",
        dict(
            start=c.now(),
            python=platform.python_version(),
            torch=t.__version__,
            numpy=np.__version__,
            scipy=c.scipy.__version__,
            workers=c.WORKERS,
            machine=platform.machine(),
            os=platform.system(),
            release=platform.release(),
            threads=t.get_num_threads(),
        ),
    )
    jobs = [(a, k, s) for k in KEYS for s in SEEDS for a in ARCHS]
    rows = []
    block = len(ARCHS) * len(SEEDS)
    with (
        ProcessPoolExecutor(
            max_workers=c.WORKERS, mp_context=multiprocessing.get_context("spawn")
        ) as pool,
        (RAW / "observations.jsonl").open("x") as log,
    ):
        for rec in pool.map(fit, jobs):
            print(json.dumps(rec, allow_nan=False), file=log, flush=True)
            rows.append(rec)
            if len(rows) % block == 0:
                print(
                    f"{len(rows)}/{len(jobs)} {rec['key']} finished",
                    file=sys.stderr,
                    flush=True,
                )
    for seed in SEEDS:
        z = [r for r in rows if r["seed"] == seed]
        for a in ARCHS:
            assert len({r["initial"] for r in z if r["architecture"] == a}) == 1
        for k in KEYS:
            assert len({r["first_batch"] for r in z if r["key"] == k}) == 1
        assert len({r["draw_state"] for r in z if r["key"] != "full"}) == 1
        assert len({r["transform_state"] for r in z if r["key"] != "bare"}) == 1
    return dict(points=points(rows))


def smoke():
    check()
    xx, yy = data("train")
    ev = (xx[:100], yy[:100])
    d = small("p54")
    ref, ys, _ = c.train(d, ev, 610, 12, "all", steps=5)
    for a in ARCHS:
        info, pred, _ = m.student(a, d, ev, 610, steps=5)
        assert info["params"] == P["params_by_arch"][a]
        if a == "max":
            assert info["state_sha"] == ref["state_sha"] and np.array_equal(
                pred["5"], ys["5"]
            )
            first = info["first_batch"]
        assert info["first_batch"] == first
    assert t.equal(
        m.Patches()(xx[:8]),
        t.nn.functional.unfold(xx[:8], kernel_size=3, stride=3).transpose(1, 2),
    )
    print(
        "Matched original CNN after five updates, verified patch ordering, input files and paired batches."
    )


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable assertions.")
    if "--smoke" in sys.argv:
        smoke()
    else:
        print(
            json.dumps(
                run(TASK if "--replay" in sys.argv else json.load(sys.stdin)),
                allow_nan=False,
            )
        )
