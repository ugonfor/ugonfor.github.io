"""Offline replay for the Qwen / Raon state precision experiment.

Place this file and results.json in one directory, install NumPy, then run
    python run.py
    python run.py --cohorts ABC --section tail
    python run.py --json summary.json
To rebuild results.json from a new MLX run, see the reproduction archive.
The numerical replay needs only the supplied loss summaries.
"""

import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
BASE = ("fp32", "ptq", "ptq5")
TRAIN = ("short", "c4", "c16", "refresh")
HANDOFF_BASE = ("fp32", "ptq", "B_short", "B_c4", "B_c16")
PAIRS = (
    ("c16", "ptq"),
    ("c16", "short"),
    ("c4", "short"),
    ("c4", "ptq"),
    ("c16", "c4"),
    ("c16", "refresh"),
    ("refresh", "short"),
    ("c16", "ptq5"),
    ("c4", "ptq5"),
    ("short", "ptq"),
)
SLICES = {"full": slice(0, 32), "first": slice(0, 8), "tail": slice(24, 32), "first1k": slice(0, 2)}
MODELS = ("Qwen3.5-0.8B-Base", "Raon-1-nano")
N = 20000
SEED = 20261225


def read(f):
    return json.loads(f.read_text(encoding="utf-8"))


def dump(f, x):
    f.write_text(
        json.dumps(x, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )


def code_hash():
    return hashlib.sha256(Path(__file__).read_bytes()).hexdigest()


def boot(x):
    # Resample paired training cohorts and held-out streams independently.
    x = np.asarray(x, dtype="d")
    rows, cols = x.shape
    rng = np.random.default_rng(SEED)
    i = rng.integers(rows, size=(N, rows))
    j = rng.integers(cols, size=(N, cols))
    return x[i[:, :, None], j[:, None, :]].mean((1, 2))


def ci(a):
    return np.quantile(a, [0.025, 0.975]).tolist()


def contrast(x):
    return dict(
        nll=float(x.mean()),
        reduction_pct=float(-100 * np.expm1(x.mean())),
        interval=ci(-100 * np.expm1(boot(x))),
        wins=int((x < 0).sum()),
        cells=int(x.size),
        cohorts_better=int((x.mean(1) < 0).sum()),
        texts_better=int((x.mean(0) < 0).sum()),
    )


def summarize(root, cohorts, section):
    # Scalar losses are averages of 512 losses, never averages of perplexities.
    matrix = {}
    late = {}
    for method in BASE + TRAIN:
        keys = [f"{c}_{method}" for c in cohorts] if method in TRAIN else [method]
        cells = np.array([root["bins"][k] for k in keys])
        assert cells.shape == (len(keys), 8, 32)
        matrix[method] = cells[:, :, SLICES[section]].mean(2)
        if root.get("late"):
            held = np.array([root["late"][k] for k in keys])
            late[method] = cells[:, :, -8:].mean(2) - held
    gap = (matrix["ptq"] - matrix["fp32"]).mean()
    total = {
        k: dict(
            nll=float(v.mean()),
            ppl=float(np.exp(v.mean())),
            gap_to_fp=float((v - matrix["fp32"]).mean()),
            recovered_pct=100 * float((matrix["ptq"] - v).mean() / gap),
        )
        for k, v in matrix.items()
    }
    delta = {k + "/" + r: contrast(matrix[k] - matrix[r]) for k, r in PAIRS}
    drift = {
        k: dict(penalty_pct=float(np.expm1(v.mean()) * 100), interval=ci(np.expm1(boot(v)) * 100))
        for k, v in late.items()
    }
    if late:
        assert abs(drift["fp32"]["penalty_pct"]) < 1e-9
    return dict(methods=total, comparisons=delta, earlier_rounding=drift)


def summarize_all(data, cohorts, section):
    assert data["code_sha256"] == code_hash()
    out = dict(cohorts=cohorts, section=section, quality={})
    for name, v in data["quality"].items():
        out["quality"][name] = summarize(v, cohorts, section)
    if "raon_handoff" in data:
        x = {k: np.asarray(rows, "d") for k, rows in data["raon_handoff"].items()}
        x.update(
            {
                k: np.asarray(rows, "d")
                for k, rows in data["quality"][MODELS[1]]["late"].items()
                if k in HANDOFF_BASE
            }
        )
        assert all(d.shape == (8,) for d in x.values())
        pairs = [
            ("fp_c16", "B_c16"),
            ("fp_c4", "B_c4"),
            ("fp_short", "B_short"),
            ("fp_c16", "ptq"),
            ("fp_c4", "ptq"),
            ("fp_short", "ptq"),
            ("c16_off", "ptq"),
            ("B_c16", "c16_off"),
            ("adapt_fp32", "fp32"),
            ("B_c16", "adapt_fp32"),
        ]
        change_after_on = x["B_c16"] - x["c16_off"]
        change_after_off = x["fp_c16"] - x["ptq"]
        d = change_after_on - change_after_off
        out["raon_handoff"] = dict(
            interaction_nll=dict(
                suffix_cost_given_on=float(change_after_on.mean()),
                suffix_cost_given_off=float(change_after_off.mean()),
                delta_nll=float(d.mean()),
                interval=ci(boot(d[None, :])),
                negative_windows=int((d < 0).sum()),
            ),
            ppl={k: float(np.exp(v.mean())) for k, v in x.items()},
            comparisons={a + "/" + b: contrast((x[a] - x[b])[None, :]) for a, b in pairs},
        )
    return out


def collect(results):
    """Assemble data from the on-device run. Each phase is timed once."""
    results = Path(results)
    data = dict(
        code_sha256=code_hash(),
        quality={},
        calibration={},
        records=[],
        total_fits=0,
        seed=SEED,
        bootstrap_draws=N,
        units=dict(
            raon_handoff="mean NLL per 4K suffix in Raon B. fp_* enables the named adapter only after the 12544-token FP32 prefix. c16_off disables the 16K adapter there. adapt_fp32 keeps the adapter and never rounds.",
            bins="mean next-token NLL in nats per consecutive 512 predictions",
            late="mean NLL of the same final 4096 predictions after a 12544-token warm prefix",
            timing="active seconds summed per phase. Starts estimated from file timestamps where needed",
        ),
    )

    def phase(en, ko, clocks, figures, fits=0):
        assert clocks
        data["total_fits"] += fits
        start = min(datetime.fromisoformat(t["start"]) for t in clocks)
        entry = dict(
            start=start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            seconds=round(sum(t["seconds"] for t in clocks), 3),
            name=en,
            name_ko=ko,
            figures=figures,
        )
        data["records"].append(entry)

    def from_end(file, seconds):
        start = datetime.fromtimestamp(file.stat().st_mtime - seconds, timezone.utc)
        return dict(start=start.isoformat(), seconds=seconds)

    def fits(path):
        history = read(path)["history"]
        assert len(history) == 128
        return from_end(path, history[-1]["s"])

    def read_scores(root, tag, kind, times):
        path = root / "scores" / kind / (tag + ".npz")
        expected = 16384 if kind == "main" else 4096
        with np.load(path) as a:
            x = a["nll"].astype("d")
            assert x.shape == (8, expected) and np.isfinite(x).all()
        clocks = read(path.with_suffix(".time.json"))
        assert sorted(
            i for row in clocks for i in range(row["window"], row.get("through", row["window"]) + 1)
        ) == list(range(1, 9))
        times.extend(clocks)
        if kind == "main":
            return x.reshape(8, 32, 512).mean(2).tolist()
        return x.mean(1).tolist()

    for label, root in zip(MODELS, (results, results / "raon")):
        w = np.load(root / ("plans/ls_budget4.npy" if root == results else "ptq.npy"))
        assert w.shape == (18, 16) and np.all(w.sum(1) == 60)
        data["calibration"][label] = w.tolist()
        bins, late = {}, {}
        groups = "ABCDE"
        times = []
        for g in groups:
            first = []
            for method in TRAIN:
                tag = g + "_" + method
                file = root / "adapters" / (tag + ".json")
                rows = read(file)
                assert rows["config"]["student_gdn_bytes"] == 2359296
                assert (
                    rows["config"]["segment"]
                    == dict(short=512, c4=4096, c16=16384, refresh=16384)[method]
                )
                assert all(
                    row["in_sha"] == (rows["history"][i - 1]["out"] if row["offset"] else None)
                    for i, row in enumerate(rows["history"])
                )
                first.append(fits(file))
            uses = [1, 2, 3]
            phase(f"{label} · {g}, four training runs", f"{label} · {g}, 학습 4회", first, uses, 4)
        for method in list(BASE) + [g + "_" + k for g in groups for k in TRAIN]:
            bins[method] = read_scores(root, method, "main", times)
        phase(f"{label} · 16K evaluation", f"{label} · 16K 평가", times, [1, 2, 3])
        times = []
        for method in bins:
            late[method] = read_scores(root, method, "late", times)
        phase(f"{label} · late switch", f"{label} · 양자화 시작 지연", times, [3])
        data["quality"][label] = dict(bins=bins, late=late)
    with np.load(results / "raon/handoff/arms.npz") as z:
        clocks = json.loads(str(z["clocks"]))
        assert len(clocks) == 8
        data["raon_handoff"] = {}
        for k in ["fp_short", "fp_c4", "fp_c16", "c16_off", "adapt_fp32"]:
            vals = z[k + "_nll"].astype("d")
            assert vals.shape == (8, 4096) and np.isfinite(vals).all()
            data["raon_handoff"][k] = vals.mean(1).tolist()
    phase("Raon B · adapter timing", "Raon B · 어댑터 적용 시점", clocks, [3])
    assert data["total_fits"] == 40
    # Percentile limits for the site. JS recomputes selected point estimates.
    data["intervals"] = {
        label: {k: v["interval"] for k, v in summarize(root, "ABCDE", "full")["comparisons"].items()}
        for label, root in data["quality"].items()
    }
    return data


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--from-dir", type=Path, help="Collect measurements from an MLX results/ directory.")
    p.add_argument("--data", type=Path, default=HERE / "results.json")
    p.add_argument("--json", type=Path, help="Write the derived tables to a separate JSON file.")
    p.add_argument(
        "--cohorts", default="ABCDE", choices=["A", "B", "C", "D", "E", "ABC", "BCDE", "ABCDE"]
    )
    p.add_argument("--section", choices=list(SLICES), default="full")
    args = p.parse_args()
    if args.from_dir:
        doc = collect(args.from_dir)
        dump(args.data, doc)
    else:
        doc = read(args.data)
    out = summarize_all(doc, args.cohorts, args.section)
    if args.json:
        assert args.json.resolve() != args.data.resolve()
        dump(args.json, out)
    print("NLL cohorts", args.cohorts, "section", args.section)
    for name, stats in out["quality"].items():
        print("\n" + name, "PPL")
        for key, r in stats["methods"].items():
            print(f"  {key:10s} {r['ppl']:.5f}")
        for key in ("c16/ptq", "c16/short", "c16/c4", "c16/refresh", "c4/short"):
            r = stats["comparisons"][key]
            lo, hi = r["interval"]
            print(f"  {key:13s} reduction {r['reduction_pct']:+.3f}% [{lo:+.3f}, {hi:+.3f}]")
        print("  Last 4K cost of starting 12288 tokens earlier")
        for k, v in stats["earlier_rounding"].items():
            print(f"  {k:10s} {v['penalty_pct']:+.3f}%")
    if "raon_handoff" in out:
        print("Raon B · last 4K after a 12544-token FP32 prefix", out["raon_handoff"]["ppl"])


if __name__ == "__main__":
    main()
