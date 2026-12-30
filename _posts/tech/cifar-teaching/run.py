"""Re-evaluate the same sealed CIFAR-10 files across architectures and image sizes."""

import os, json, sys, time, platform, multiprocessing
from pathlib import Path
from functools import lru_cache
from concurrent.futures import ProcessPoolExecutor
import students as m, native, codec, prepare
from students import t, np, base as c

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("CIFAR_OUT", HERE / "raw")).resolve()
PLAN = json.loads((HERE / "plan.json").read_text())
RUNS = {job["id"]: job for job in PLAN["runs"]}
P = RUNS["small"]["params"]
BLOCKS = P["blocks"]
ARCHS = P["architectures"]
UNSEEN = ARCHS[1:]
INPUTS = P["catalogue"]
MANIFEST = json.loads((HERE / "inputs/manifest.json").read_text())


@lru_cache(None)
def inputs(key, block):
    spec = INPUTS[key]
    s = spec["side"]
    n = spec["ipc"]
    f = HERE / "inputs" / str(block) / (key + ".bin")
    raw = f.read_bytes()
    proof = MANIFEST["files"][str(block)][key]
    assert spec["bytes"] == len(raw) == proof["size"] and c.sha(raw) == proof["sha"]
    x, y = codec.decode(raw, s, n)
    assert x.shape == (10 * n, 3, 12, 12) and t.equal(y, t.arange(10).repeat(n))
    return x, y


def validate():
    assert P["archival_digest"] == c.DIGEST and P["batch"] == 64 and P["steps"] == 1000
    assert (
        ARCHS == list(m.ARCHS)
        and BLOCKS == prepare.BLOCKS
        and INPUTS == prepare.catalogue()
    )
    for k, h in P["lock"].items():
        assert c.sha((HERE / k).read_bytes()) == h, k
    for k in INPUTS:
        for b in BLOCKS:
            inputs(k, b)
    c.check_data()


def fit(item):
    rid, k, a, b, seed = item
    start = time.monotonic()
    if rid == "small":
        d = c.read("train") if k == "full" else inputs(k, b)
        r, y, _ = m.student(a, d, c.read("test"), seed, steps=1000)
    else:
        assert a == "native"
        d = native.read("train") if k == "full" else native.enlarge(inputs(k, b))
        r, y, _ = native.fit(
            d, native.read("test"), seed, steps=1000, trace=RUNS[rid]["params"]["trace"]
        )
    trace = RUNS[rid]["params"]["trace"]
    buf = b"".join(y[str(j)].tobytes() for j in trace)
    assert len(buf) == len(trace) * 10000 and r["params"] == P["parameter_counts"][a]
    path = ROOT / rid / a / str(seed)
    path.mkdir(parents=True, exist_ok=True)
    with (path / (k + ".u8")).open("xb") as f:
        f.write(buf)
    return dict(
        key=k, block=b, seconds=time.monotonic() - start, prediction_sha=c.sha(buf), **r
    )


def readings(rid, obs):
    def acc(a, k, step=1000):
        counts = [
            r["trajectory"][str(step)]
            for r in obs
            if r["architecture"] == a and r["key"] == k
        ]
        assert len(counts) == len(BLOCKS) * (1 if rid == "native" else 2)
        return sum(counts) / (100 * len(counts))

    if rid == "native":
        return {
            "4": {
                k: [[s, acc("native", k, s)] for s in RUNS[rid]["params"]["trace"]]
                for k in RUNS[rid]["params"]["keys"]
            }
        }
    eq = sorted(prepare.TRIPLET)

    def held(k):
        return sum(acc(a, k) for a in UNSEEN) / len(UNSEEN)

    return {
        "1": {a: [[s, acc(a, prepare.key("d", s, k))] for s, k in eq] for a in ARCHS},
        "2": {
            kind: [[s, held(prepare.key(kind, s, k))] for s, k in eq]
            for kind in ["r", "n", "i", "d"]
        },
        "3": {
            f"grid{s}": [
                [codec.payload_bytes(s, k), held(prepare.key("d", s, k))]
                for k in [1, 4, 16]
            ]
            for s in [3, 6, 12]
        },
    }


def jobs(rid):
    cfg = RUNS[rid]["params"]
    return [
        (rid, k, a, b, seed)
        for k in cfg["keys"]
        for b, draws in zip(BLOCKS, cfg["seeds"])
        for seed in draws
        for a in cfg["architectures"]
    ]


def measure(job):
    rid = job["id"]
    assert job == RUNS[rid]
    validate()
    out = ROOT / rid
    if out.exists() and any(out.iterdir()):
        raise ValueError("Output already present. Supply an empty directory.")
    out.mkdir(exist_ok=True, parents=True)
    c.write_json(
        out / "env.json",
        dict(
            start=c.now(),
            workers=c.WORKERS,
            torch=t.__version__,
            python=platform.python_version(),
            numpy=np.__version__,
            system=platform.system(),
            release=platform.release(),
            machine=platform.machine(),
            threads=t.get_num_threads(),
        ),
    )
    todo = jobs(rid)
    n = len(todo) // len(job["params"]["keys"])
    records = []
    with (
        ProcessPoolExecutor(
            max_workers=c.WORKERS, mp_context=multiprocessing.get_context("spawn")
        ) as executor,
        (out / "observations.jsonl").open("x") as log,
    ):
        for r in executor.map(fit, todo):
            records.append(r)
            print(json.dumps(r, allow_nan=False), file=log, flush=True)
            if len(records) % n == 0:
                print(
                    f"{rid} {len(records)}/{len(todo)} {r['key']} done",
                    file=sys.stderr,
                    flush=True,
                )
    for s in {item["seed"] for item in records}:
        these = [item for item in records if item["seed"] == s]
        for a in job["params"]["architectures"]:
            assert len({v["initial"] for v in these if v["architecture"] == a}) == 1
        for k in job["params"]["keys"]:
            assert len({v["first_batch"] for v in these if v["key"] == k}) == 1
        assert len({v["transform_state"] for v in these}) == 1
    return dict(points=readings(rid, records))


def smoke():
    validate()
    for side in [3, 6, 12]:
        n = codec.scalars(side)
        z = t.arange(10 * n).reshape(10, n) % 8
        assert t.equal(codec.unpack(codec.pack(z, side), side, 1).long(), z)
    s = inputs("d3x1", BLOCKS[0])
    assert codec.payload_bytes(3, 1) == 42
    for side, ipc in prepare.TRIPLET:
        assert codec.payload_bytes(side, ipc) == 660
    x, y = c.read("train")
    assert t.equal(
        m.Patches()(x[:12]),
        t.nn.functional.unfold(x[:12], kernel_size=3, stride=3).transpose(1, 2),
    )
    d = inputs("d6x4", BLOCKS[0])
    for a in ARCHS:
        r, _, _ = m.student(a, d, (x[:128], y[:128]), 335, steps=3)
        assert r["params"] == P["parameter_counts"][a]
        if a == "max":
            first = r["first_batch"]
            initial = r["initial"]
        if a == "avg":
            assert initial == r["initial"]
        assert r["first_batch"] == first
    xx, yy = native.read("train")
    assert t.equal(y, yy)
    reduced = t.nn.functional.interpolate(
        xx[:100].float() / 255,
        (12, 12),
        mode="bilinear",
        align_corners=False,
        antialias=True,
    )
    assert t.equal(x[:100], reduced)
    r, _, _ = native.fit(native.enlarge(d), (xx[:128], yy[:128]), 335, steps=3)
    assert r["params"] == P["parameter_counts"]["native"]
    print(
        "Training-only checks passed for six networks, 90 input files and the 3-bit codec."
    )


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable assertions.")
    if "--smoke" in sys.argv:
        smoke()
    elif "--replay" in sys.argv:
        for k in sys.argv[2:] or list(RUNS):
            print(json.dumps(measure(RUNS[k])), flush=True)
    else:
        print(json.dumps(measure(json.load(sys.stdin)), allow_nan=False))
