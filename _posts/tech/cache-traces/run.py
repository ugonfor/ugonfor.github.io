"""Re-aggregate measured rows for one planned experiment. Offline and read-only.

Call with one plan run on standard input. Recomputing the plots does not repeat
model downloads or inference. See README.md for the separate acquisition path.
"""

from pathlib import Path
import csv, json, sys
import numpy as np

ROOT = Path(__file__).resolve().parent
D = ROOT / "data"
DEPTHS = [0, 5, 13, 21, 29, 37]


def rows(key):
    with (D / (key + ".csv")).open() as f:
        return list(csv.DictReader(f))


def load(key):
    return json.loads((D / (key + ".json")).read_bytes())


def points(x, y):
    assert len(x) == len(y)
    return [[int(t), float(v)] for t, v in zip(x, y)]


def bins(z, n):
    assert z.ndim == 2 and z.shape[1] % n == 0
    return points(range(n, z.shape[1] + 1, n), z.reshape(len(z), -1, n).mean((0, 2)))


def rate(t):
    return 100 * t["correct"] / t["total"]


def aggregate(fid):
    out = {}
    if fid == 1:
        with np.load(D / "state32_features.npz", allow_pickle=False) as z:
            w = np.stack(
                [z[f"q4_{i}_k_projection"] for i in range(40) if i % 4 != 3]
            ).astype(float)
        assert w.shape == (30, 16, 128)
        for key, a in [("last", w[:, -1:]), ("other", w[:, :-1])]:
            out[key] = points(
                range(8, 129, 8), a.reshape(30, -1, 16, 8).mean((0, 1, 3))
            )
    elif fid == 2:
        rr = rows("equivalence")
        for k in ["original", "omit_last", "combined"]:
            a = [r for r in rr if r["version"] == k]
            out[k] = points([r["layer"] for r in a], [r["score"] for r in a])
    elif fid == 3:
        rr = rows("release_pairs")
        for key in ("q4", "i1", "ums", "imb"):
            a = [r for r in rr if r["first"] == key]
            layers = sorted(set(int(r["layer"]) for r in a))
            out[key] = points(
                layers,
                np.cumsum(
                    [
                        sum(int(r["equal"]) for r in a if int(r["layer"]) == i)
                        for i in layers
                    ]
                ),
            )
    elif fid == 4:
        rr = rows("ds_alignment")
        for path in ("main", "swa"):
            for part in ("all", "nope"):
                gs = (4, 8, 16, 32, 64)

                def score(g):
                    a = [
                        int(r["optimal"])
                        for r in rr
                        if r["model"] == "d410"
                        and r["path"] == path
                        and r["part"] == part
                        and r["metric"] == "effective"
                        and int(r["group"]) == g
                    ]
                    assert len(a) == (4 if path == "main" else 40)
                    return 100 * np.mean(a)

                out[path + "_" + part] = points(gs, [score(g) for g in gs])
    elif fid == 5:
        rr = rows("rotary")
        for proj, name in [("k", "key"), ("v", "value")]:
            x = np.array(
                [
                    float(r["similarity"])
                    for r in rr
                    if r["proj"] == proj
                    and r["model"] == "parent"
                    and r["order"] == "half"
                ]
            ).reshape(13, 4)
            out[name] = points(range(1, 14), x[:, :3].mean(1) - x[:, 3])
    elif fid == 6:
        rr = rows("weighted_grid")
        for key in ("observed_raw", "noise_raw", "observed_weighted", "noise_weighted"):
            a = (
                np.array([float(r[key]) for r in rr if r["proj"] in ("k", "v")])
                .reshape(13, 4, 2)
                .mean(2)
            )
            out[key] = points(range(1, 14), np.cumsum(a[:, 3] < a[:, :3].min(1)))
    elif fid in (7, 8):
        rr = rows("rotation")
        xs, arms = (
            ([2, 3, 4], ["H2", "H3", "H4"])
            if fid == 7
            else (
                [0, 1, 2, 3, 4, 5, 8, 16],
                ["H2s0", "H2s1", "H2s2", "H2s3", "H2", "H2s5", "H2s8", "H2s16"],
            )
        )
        for key in ("lfm", "kv1"):

            def nll(a):
                data = [
                    float(r["nll"])
                    for r in rr
                    if r["policy"] == a and r["model"] == key
                ]
                assert len(data) == 16
                return np.mean(data)

            out[key] = points(xs, [np.exp(nll(a)) for a in arms])
    elif fid == 9:
        rr = rows("glimmer_main")
        for reg in ["qad", "ptq"]:

            def nll(a):
                s = [float(r["nll"]) for r in rr if r["key"] == reg + "_" + a]
                assert len(s) == 16
                return np.mean(s)

            out[reg] = points(
                [16, 32, 64], [nll(a) - nll("high") for a in ["g16", "native", "g64"]]
            )
    elif fid == 10:
        with np.load(D / "glimmer_cross_positions.npz", allow_pickle=False) as a:
            for r in ("qad", "ptq", "nvqad", "nvptq"):
                out[r] = bins(a[r + "_nv_kl"] - a[r + "_native_kl"], 32)
    elif fid == 11:
        with np.load(D / "q4_main_positions.npz", allow_pickle=False) as a:
            for key in ("nv", "shift", "permute", "int4"):
                out[key] = bins(a[key + "_kl"], 16)
    elif fid == 12:
        with np.load(D / "q4_long_positions.npz", allow_pickle=False) as a:
            for key in ("nv", "state4", "state64", "joint"):
                out[key] = bins(a[key + "_kl"], 64)
    elif fid == 13:
        rr = rows("response_diffs")
        for code in ("int", "fp", "mx"):
            seq = [
                r
                for r in rr
                if r["format"] == code
                and r["scope"] == "all"
                and r["axis"] == "key"
                and r["order"] == "shift"
                and r["metric"] == "gated"
                and r["layer"] == "-1"
            ]
            out[code] = points([r["width"] for r in seq], [r["relative"] for r in seq])
    elif fid == 14:
        obj = load("folded_summary")["tests"]
        for key in ("five_kernel", "five_size", "ft_i4_kernel", "i4_noise_kernel"):
            out[key] = points(
                [8, 16, 32], [rate(obj[str(u)][key]) for u in (8, 16, 32)]
            )
    elif fid == 15:
        obj = load("inverse_summary")["tests"]
        for key in ("five_cosine", "large_cosine", "large_euclidean", "large_moments"):
            out[key] = points(
                [8, 16, 32], [rate(obj[f"32_{u}_" + key]) for u in (8, 16, 32)]
            )
    elif fid == 16:
        obj = load("shadow_summary")["layers"]
        for key in ("local", "transfer", "unit"):

            def test(i):
                src = i if key == "local" else 0
                kind = "unit" if key == "unit" else "moments"
                return obj[str(i)]["tests"][f"from{src}_five_{kind}"]

            out[key] = points(DEPTHS, [rate(test(i)) for i in DEPTHS])
    elif fid in (17, 18):
        paired = fid == 17
        seq = rows("weight_move" if paired else "weight_phase")
        table = {}
        for r in seq:
            if (
                r["kind"] != "Q4"
                or r["width"] != "32"
                or r["part"][:3] not in ("GDN", "QSA")
            ):
                continue
            k = r["pair" if paired else "model"]
            if k not in (("BC", "BW", "BM", "CM") if paired else ("B", "W", "C", "M")):
                continue
            key = k, int(r["shift"]), int(r["layer"])
            if paired and not r["cos"]:
                continue
            val = (
                float(r["cos"]) if paired else 100 * int(r["near"]) / int(r["eligible"])
            )
            table.setdefault(key, []).append(val)
        for k in ("BC", "BW", "BM", "CM") if paired else ("B", "W", "C", "M"):
            y = []
            for shift in range(32):
                xx = [
                    np.mean(table[k, shift, i])
                    for i in range(40)
                    if (k, shift, i) in table
                ]
                assert xx, (k, shift)
                y.append(np.mean(xx))
            out[k.lower()] = points(range(32), y)
    else:
        raise ValueError(fid)
    return out


def measure(run):
    spec = json.loads((ROOT / "plan.json").read_text())
    base = next(r for r in spec["runs"] if r["id"] == run["id"])
    assert base["figures"] == run["figures"] and base["params"] == run["params"]
    pts = {str(i): aggregate(i) for i in run["figures"]}
    for key, lines in pts.items():
        assert set(lines) == set(spec["figures"][key]["series"])
        assert all(
            np.isfinite(v).all() and (np.diff(np.asarray(v)[:, 0]) > 0).all()
            for v in lines.values()
        )
    return {"points": pts}


if __name__ == "__main__":
    print(json.dumps(measure(json.load(sys.stdin)), allow_nan=False))
