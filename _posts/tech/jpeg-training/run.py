"""Extract the paired plots from the supplied JPEG measurements. See ../README.md."""

import csv
import json
import sys
from pathlib import Path

D = Path(__file__).resolve().parent.parent


def read(path):
    return json.loads((D / path).read_text())


def measure(run):
    meta = read("sizes.json")
    if run["id"] == "bytes":
        x = {row["q"]: row for row in meta["measurements"] if row["mode"] == "shared"}
        z = {row["q"]: row for row in meta["measurements"] if row["mode"] == "tile"}
        keys = sorted(x)
        assert keys == sorted(z)
        a = meta["raw"] / 1e6
        out = {"separate": [], "shared": [], "tile": []}
        stages = []
        for q in keys:
            b, c, t = x[q]["ordinary"] / 1e6, x[q]["bytes"] / 1e6, z[q]["bytes"] / 1e6
            assert x[q]["ordinary"] - x[q]["bytes"] == 49999 * x[q]["header"]
            for k, v in zip(out, (b, c, t)):
                out[k].append([q, v])
            stages.append([[a, a], [b, b], [b, c]])
        return dict(points={"1": out}, frames={"1": {"shared": stages}})
    assert run["id"] == "training"
    with (D / "raw/trajectory.csv").open() as f:
        rows = list(csv.DictReader(f))
    results = {}
    for k in ("y34", "shared", "tile", "default"):
        results[k] = []
        for t in [100, 400, 1000]:
            block = [r for r in rows if r["file"] == k and int(r["step"]) == t]
            assert (
                len(block) == len({r["model"] for r in block}) == 5
                and sum(int(r["n"]) for r in block) == 140
            )
            results[k].append([t, max(float(r["mean"]) for r in block)])
    return dict(points={"2": results})


def export(key):
    record = read("sizes.json" if key == "bytes" else "raw/clock.json")
    run = next(r for r in read("jpeg-training/plan.json")["runs"] if r["id"] == key)
    return {
        **run,
        "start": record["start"],
        "device": "CPU",
        "gpus": 0,
        "seconds": record["seconds"],
        **measure(run),
    }


if __name__ == "__main__":
    print(
        json.dumps(
            export(sys.argv[1]) if len(sys.argv) > 1 else measure(json.load(sys.stdin)),
            ensure_ascii=False,
            allow_nan=False,
            indent=2,
        )
    )
