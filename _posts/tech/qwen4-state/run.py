"""Rebuild the article curves from measured arrays. See reproduce.py for one-command checks."""

from pathlib import Path
import csv
import json
import sys
import numpy as np

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"


def read(name):
    return json.loads((DATA / (name + ".json")).read_bytes())


def table(name):
    with (DATA / (name + ".csv")).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def arr(name, k):
    with np.load(DATA / (name + ".npz"), allow_pickle=False) as z:
        return z[k]


def points(x, y):
    values = [[int(i), float(f"{float(j):.11g}")] for i, j in zip(x, y, strict=True)]
    assert np.isfinite(values).all() and (np.diff(np.asarray(values)[:, 0]) > 0).all()
    return values


def order(grid, split, bits, axis, width):
    spec = read("profiles_" + grid)
    rows = spec["splits"][split]
    x = []
    y = []
    for j, r in enumerate(spec["policies"]):
        if r["bits"] == bits and r["axis"] == axis and r["width"] == width:
            x.append(np.log2(r["period"]))
            y.append(100 * np.expm1(rows["scores"][j]))
    assert x == list(range(9))
    return points(x, y)


def measure_line(n, k):
    if n == 1:
        x = [
            1,
            2,
            4,
            8,
            12,
            16,
            20,
            24,
            32,
            40,
            48,
            64,
            80,
            96,
            112,
            128,
            160,
            192,
            224,
            256,
        ]
        v = np.array([float(u[k]) for u in table("retention")])
        assert v.size == 960
        return points(x, [100 * (v <= i).mean() for i in x])
    if n in (2, 3):
        if k == "moved":
            curve = arr("gauge", "variance")[7]
        else:
            curve = arr(
                "geometry",
                dict(raw="raw_K_32", omit="raw_K15_32", filter="filter_K_32")[k],
            )
        ratio = (curve / curve.mean(1, keepdims=True)).mean(0)
        return points(range(32), 100 * (1 - ratio) if n == 2 else ratio)
    if n == 4:
        m = read("trace")
        r = arr("trace", "raw")[
            :, :, m["curve"].index("int6_k64_p64_a0" if k == "b6" else "int8_k64_p4_a0")
        ]
        base = arr("trace", "reference").sum(-1, keepdims=True)
        y = 100 * np.cumsum((r / base).mean((0, 1)))
        return points(range(0, 513, 16), np.r_[0.0, y[15::16]])
    if n == 5:
        return order("main", k, 8, "k", 64)
    if n == 6:
        return order("main", "all", int(k[1:]), "k", 64)
    if n == 7:
        return order("main" if k == "k64" else k, "all", 6, "k", int(k[1:]))
    if n == 8:
        return order(
            "float" if k == "fp" else k, "all", 4, "v", 32 if k == "fp" else int(k[1:])
        )
    if n == 9:
        name = "int8_k64_p64_a0" if k == "b8" else "int6_k64_p32_a0"
        y = read("layout")[name]["uplift"][3:]
        return points(range(1, 33), sorted(y))
    if n == 10:
        b, t = (8, 64) if k == "b8" else (6, 32)
        selected = [
            r
            for r in table("sensitivity_clock")
            if int(r["bits"]) == b
            and int(r["period"]) == t
            and r["stage"] == "gated"
            and int(r["window"]) == 513
            and r["stimulus"] == "all"
        ]
        assert [float(r["fraction"]) for r in selected] == [0, 0.25, 0.5, 0.75]
        return points([0, 25, 50, 75], [float(r["uplift"]) for r in selected])
    if n == 11:
        rows = [
            r
            for r in table("sensitivity_length")
            if int(r["bits"]) == 4
            and int(r["period"]) >= 16
            and r["stage"] == "gated"
            and int(r["window"]) == 2049
            and r["stimulus"] == k
        ]
        assert [int(r["period"]) for r in rows] == [16, 32, 64, 128, 256]
        return points(range(4, 9), [float(r["native"]) * 100 for r in rows])
    if n == 12:
        meta = read("training")
        a = arr("training", "loss")[:, meta["arms"].index(k)]
        return points(range(1, 4), a.reshape(30, 3, 8, 32).mean((0, 2, 3)) * 100)
    if n == 13:
        v = arr("teacher", "holdout")
        m = read("calibration")
        y = []
        for b in [3, 4, 6]:
            key = f"b{b}p1"
            j = m["snapshots"].index("high" if k == "high" else key)
            y.append(100 * v[:, j, :, m["auxiliary"]["policies"].index(key), 1].mean())
        return points((3, 4, 6), y)
    if n in (14, 15):
        x = (1, 5, 15)
        z = read("accuracy" if n == 14 else "gradient_accuracy")
        return points(x, [100 * z["primary"][str(j)][k]["bacc"] for j in x])
    if n == 16:
        name = "fp32" if k == "fp" else f"int{k[1:]}_k64_p1_a0"
        z = arr("collision", "path")[:, read("collision")["policies"].index(name), :, 1]
        return points((1, 2, 3, 4), z.mean(0))
    if n == 17:
        vals = table("adam")
        x = (2, 3, 4, 5, 6, 8)
        y = []
        for b in x:
            u = [
                int(r["changed_bf16"])
                for r in vals
                if int(r["gains"]) == (1 if k == "tied" else 64)
                and r["policy"].startswith(f"int{b}_")
            ]
            assert len(u) == 270
            y.append(100 * (np.array(u) == 0).mean())
        return points(x, y)
    raise KeyError(n)


def measure(run):
    plan = json.loads((ROOT / "plan.json").read_bytes())
    same = next(z for z in plan["runs"] if z["id"] == run["id"])
    assert same["params"] == run["params"] and same["figures"] == run["figures"]
    result = {}
    for n in run["figures"]:
        own = run["params"]["series"][str(n)]
        assert set(own) <= set(plan["figures"][str(n)]["series"])
        result[str(n)] = {k: measure_line(n, k) for k in own}
    return {"points": result}


if __name__ == "__main__":
    print(json.dumps(measure(json.load(sys.stdin)), allow_nan=False))
