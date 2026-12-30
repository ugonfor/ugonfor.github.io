"""Test the validation-chosen routes and extreme byte controls on CIFAR-10."""

import os, json, time, sys, platform, multiprocessing
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from choose import (
    HOME,
    BLOCKS,
    NEW,
    TEST_SEEDS,
    FILES,
    NAMES,
    source,
    route,
    c,
    t,
    m,
    np,
)

ROOT = Path(os.environ.get("SHARING_OUT", HOME / "raw"))
PLAN = json.loads((HOME / "plan.json").read_text())
JOB = PLAN["runs"][0]
P = JOB["params"]
ASSIGN = json.loads((HOME / "selection/assignments.json").read_text())
TRACE = P["trace"]


def validate():
    assert (
        P["architectures"] == NEW
        and P["blocks"] == BLOCKS
        and P["seeds"] == TEST_SEEDS
        and P["files"] == list(FILES)
    )
    for path, digest in P["lock"].items():
        assert c.sha((HOME / path).read_bytes()) == digest, path
    for b, v in zip(BLOCKS, ASSIGN["votes"], strict=True):
        assert route(np.array(v)) == ASSIGN["assignments"][str(b)]
        for k in FILES:
            x, y = source(b, k)
            assert t.equal(y, t.arange(10).repeat(FILES[k][1]))
    c.check_data()


def fit(item):
    b, s, k, a = item
    start = time.monotonic()
    r, p, _ = m.student(
        a, source(b, k), c.read("test"), s, steps=1000, checkpoints=TRACE
    )
    buf = b"".join(p[str(j)].tobytes() for j in TRACE)
    assert len(buf) == len(TRACE) * 10000 and r["params"] == P["parameter_counts"][a]
    f = ROOT / a / str(s) / (k + ".u8")
    f.parent.mkdir(parents=True, exist_ok=True)
    with f.open("xb") as stream:
        stream.write(buf)
    return dict(block=b, key=k, seconds=time.monotonic() - start, sha=c.sha(buf), **r)


def points(rows):
    tab = {(r["seed"], r["architecture"], r["key"]): r["trajectory"] for r in rows}

    def value(key, j, arch=None):
        counts = []
        for b, seeds in zip(BLOCKS, TEST_SEEDS):
            use = [key] * 4 if key in FILES else ASSIGN["assignments"][str(b)][key]
            for a, k in zip(NEW, use):
                if arch is None or arch == a:
                    for s in seeds:
                        counts.append(tab[s, a, k][str(j)])
        return sum(counts) / (len(counts) * 100)

    return {
        "1": {k: [[j, value(k, j)] for j in TRACE] for k in ("max", "fixed", "1", "3")},
        "2": {a: [[q, value(str(q), 1000, a)] for q in (1, 2, 3)] for a in NEW},
        "3": {
            k: [[j, value(k, j)] for j in TRACE]
            for k in ("r3x1", "n3x1", "p3x1", "i3x1", "d3x1", "r6x4")
        },
    }


def measure(job):
    assert job == JOB
    validate()
    if ROOT.exists() and any(ROOT.iterdir()):
        raise ValueError("Please choose an empty folder.")
    ROOT.mkdir(parents=True, exist_ok=True)
    c.write_json(
        ROOT / "env.json",
        dict(
            start=c.now(),
            workers=c.WORKERS,
            python=platform.python_version(),
            numpy=np.__version__,
            torch=t.__version__,
            system=platform.system(),
            machine=platform.machine(),
            release=platform.release(),
            threads=t.get_num_threads(),
        ),
    )
    tasks = [
        (b, s, k, a)
        for b, seeds in zip(BLOCKS, TEST_SEEDS)
        for k in FILES
        for s in seeds
        for a in NEW
    ]
    rows = []
    with (
        ProcessPoolExecutor(
            max_workers=c.WORKERS, mp_context=multiprocessing.get_context("spawn")
        ) as pool,
        (ROOT / "observations.jsonl").open("x") as stream,
    ):
        for r in pool.map(fit, tasks):
            print(json.dumps(r, allow_nan=False), file=stream, flush=True)
            rows.append(r)
            if len(rows) % 72 == 0:
                print(len(rows), "of 720 test fits", file=sys.stderr, flush=True)
    assert len(rows) == 720
    for s in sum(TEST_SEEDS, []):
        these = [r for r in rows if r["seed"] == s]
        for a in NEW:
            assert len({r["initial"] for r in these if r["architecture"] == a}) == 1
        for k in FILES:
            assert len({r["first_batch"] for r in these if r["key"] == k}) == 1
        assert len({r["transform_state"] for r in these}) == 1
    return dict(points=points(rows))


def smoke():
    validate()
    (x, y), _ = c.development()
    for k in ("d6x4", "p3x1"):
        first = set()
        for a in NEW:
            r, _, _ = m.student(
                a, source(BLOCKS[0], k), (x[:100], y[:100]), 12345, steps=3
            )
            first.add(r["first_batch"])
        assert len(first) == 1
    print("All 90 input files, ten assignments and training-only paired checks passed.")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable Python assertions")
    if "--smoke" in sys.argv:
        smoke()
    else:
        print(
            json.dumps(
                measure(JOB if "--replay" in sys.argv else json.load(sys.stdin)),
                allow_nan=False,
            )
        )
