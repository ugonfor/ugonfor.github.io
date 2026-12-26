"""Offline replay for the Qwen / Raon state precision experiment.

Place this file and results.json in one directory, install NumPy, then run
    python run.py
    python run.py --cohorts ABC --section tail
    python run.py --json summary.json
To rebuild results.json from a new MLX run, see the reproduction archive.
Raw training text and generated answers are not needed for the replay.
"""

import argparse
import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
BASE = ("fp32", "ptq", "ptq5")
TRAIN = ("short", "c4", "c16", "refresh")
CHAT = ("fp32", "ptq", "B_short", "B_c4", "B_c16")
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
CHAT_MODELS = ("Qwen3.5-0.8B", "Raon-1-nano")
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


def sign_test(x):
    # Conditional on discordant items, count the two tails of Binomial(n, 1/2).
    n = int(np.count_nonzero(x))
    cutoff = min(int((x > 0).sum()), int((x < 0).sum()))
    return min(1.0, sum(math.comb(n, k) for k in range(cutoff + 1)) * 2.0 ** (1 - n))


def generation(root):
    fields = root["columns"]
    scores = {}
    paired = {}
    raw = {}
    for tag in CHAT:
        rows = root["items"][tag]
        assert len(rows) == 128
        x = dict(zip(fields, np.asarray(rows, dtype="d").T))
        raw[tag] = x
        scores[tag] = dict(
            answers=int(x["submitted"].sum()),
            correct=int(x["correct"].sum()),
            aux_correct=int(x["aux_correct"].sum()),
            closed=int(x["closed"].sum()),
            capped=int(x["cap"].sum()),
            mean_tokens=float(x["tokens"].mean()),
            rep_pct=float((x["duplicate"] / np.maximum(x["grams"], 1)).mean() * 100),
            pooled_rep_pct=float(x["duplicate"].sum() / max(1, x["grams"].sum()) * 100),
        )
    for trial, refs in [
        ("B_c16", ("B_short", "ptq", "B_c4", "fp32")),
        ("B_c4", ("B_short", "ptq", "fp32")),
        ("B_short", ("ptq",)),
    ]:
        for ref in refs:
            tests = {}
            for indicator in ("correct", "submitted", "aux_correct", "eos"):
                field = "cap" if indicator == "eos" else indicator
                sign = -1 if indicator == "eos" else 1
                x = sign * (raw[trial][field] - raw[ref][field])
                tests[indicator] = dict(
                    difference_pp=float(x.mean() * 100),
                    interval=ci(boot(x[None, :]) * 100),
                    gains=int((x > 0).sum()),
                    losses=int((x < 0).sum()),
                    paired_exact_p=sign_test(x),
                )
            paired[trial + "/" + ref] = tests
    return dict(methods=scores, paired=paired)


def item_intervals(data):
    return {
        name: {
            pair: {field: stats["interval"] for field, stats in tests.items()}
            for pair, tests in generation(rows)["paired"].items()
        }
        for name, rows in data.items()
    }


def temporal_stats(root, section):
    result = {}
    for order, v in root.items():
        assert set(v) == {"reset", "detach", "full"}
        x = {k: np.asarray(n)[:, SLICES[section]].mean(1) for k, n in v.items()}
        assert all(i.shape == (8,) for i in x.values())
        result[order] = dict(
            ppl={k: float(np.exp(a.mean())) for k, a in x.items()},
            full_vs_detach=contrast((x["full"] - x["detach"])[None, :]),
            detach_vs_reset=contrast((x["detach"] - x["reset"])[None, :]),
            full_vs_reset=contrast((x["full"] - x["reset"])[None, :]),
        )
    return result


def temporal_intervals(data):
    out = {}
    for key in ("bptt", "raon_bptt"):
        if not data.get(key):
            continue
        out[key] = {}
        for section in ("full", "first", "tail"):
            stats = temporal_stats(data[key], section)
            out[key][section] = {
                order: {k: v["interval"] for k, v in row.items() if k != "ppl"}
                for order, row in stats.items()
            }
    return out


def history_effect(data, name, cohorts, section):
    arrays = {}
    for key in ("short", "c4", "refresh4", "c16", "refresh"):
        src = data["refresh4"][name] if key == "refresh4" else data["quality"][name]["bins"]
        z = np.asarray([src[c + "_" + key] for c in cohorts])
        assert z.shape == (len(cohorts), 8, 32)
        arrays[key] = z[:, :, SLICES[section]].mean(2)
    pairs = (
        ("c4", "refresh4"),
        ("refresh4", "short"),
        ("c4", "short"),
        ("c16", "refresh"),
        ("refresh", "short"),
        ("c16", "short"),
        ("refresh", "refresh4"),
    )
    d = arrays["c16"] - arrays["refresh"] - (arrays["c4"] - arrays["refresh4"])
    return dict(
        ppl={k: float(np.exp(x.mean())) for k, x in arrays.items()},
        comparisons={a + "/" + b: contrast(arrays[a] - arrays[b]) for a, b in pairs},
        interaction_nll=dict(mean=float(d.mean()), interval=ci(boot(d))),
    )


def fit_summary(rows):
    assert len(rows) == 128
    return dict(
        steps=len(rows),
        time_s=rows[-1]["s"],
        max_gb=max(x["memory"] for x in rows),
        kl=float(np.mean([x["loss"] for x in rows])),
        clip_steps=sum(x["gnorm"] > 1 for x in rows),
        grad_mean=float(np.mean([x["gnorm"] for x in rows])),
        boundaries=sum(x["offset"] > 0 for x in rows),
    )


def optimizer_summary(root, cohorts):
    z = {}
    for method in TRAIN:
        t = [root[c + "_" + method] for c in cohorts]
        steps = sum(x["steps"] for x in t)
        clips = sum(x["clip_steps"] for x in t)
        z[method] = dict(
            steps=steps,
            clipped=clips,
            clip_pct=100 * clips / steps,
            peak_mlx=max(x["max_gb"] for x in t),
            median_seconds=float(np.median([x["time_s"] for x in t])),
            boundaries=sum(x["boundaries"] for x in t),
        )
    return z


def collect_gradients(all_modes):
    full, short = all_modes["full"], all_modes["detach"]
    assert len(full) == len(short) == 20
    assert all(a["teacher"]["hidden_sha"] == b["teacher"]["hidden_sha"] for a, b in zip(full, short))
    assert all(
        a["out"] == b["out"] and a["kl"] == b["kl"]
        for a, b in zip(full[0]["blocks"], short[0]["blocks"])
    )
    out = {}
    for mode, history in all_modes.items():
        assert all(len(step["blocks"]) == 32 for step in history)
        row = out[mode] = {k: [t[k] for t in history] for k in ("s", "loss", "gnorm", "memory")}
        row["teacher_reused"] = sum(s["teacher"]["reused"] for s in history)
        if mode in ("full", "detach"):
            blocks = history[0]["blocks"]
            row["first_kl"] = [x["kl"] for x in blocks]
            row["first_state"] = [x["out"] for x in blocks]
        if mode == "full":
            assert all(b["replayed"] for t in history for b in t["blocks"])
            row["replayed"] = sum(len(t["blocks"]) for t in history)
            row["boundary_norms"] = [
                [b["incoming_matrix_grad_norm"] for b in t["blocks"][1:]] for t in history
            ]
    return out


def gradient_diagnostics(orders):
    out = {}
    for order, record in orders.items():
        a, b = record["full"], record["detach"]
        assert a["first_kl"] == b["first_kl"] and len(a["first_kl"]) == 32
        assert a["first_state"] == b["first_state"] and len(a["first_state"]) == 32
        z = np.asarray(a["boundary_norms"])
        assert z.shape == (20, 31) and np.isfinite(z).all() and (z > 0).all() and a["replayed"] == 640
        out[order] = dict(
            first_ratio=a["gnorm"][0] / b["gnorm"][0],
            matched_first_blocks=len(a["first_kl"]),
            replayed=a["replayed"],
            boundary_range=[float(z.min()), float(z.max())],
            methods={
                k: dict(
                    clipped=sum(x > 1 for x in v["gnorm"]),
                    peak_gb=max(v["memory"]),
                    seconds=v["s"][-1],
                    teacher_reused=v["teacher_reused"],
                )
                for k, v in record.items()
            },
        )
    return out


def summarize_all(data, cohorts, section):
    assert data["code_sha256"] == code_hash()
    out = dict(cohorts=cohorts, section=section, quality={}, generation={}, bptt={}, extrapolation={})
    for name, v in data["quality"].items():
        out["quality"][name] = summarize(v, cohorts, section)
    out["optimization"] = {
        k: optimizer_summary(rows, cohorts) for k, rows in data.get("training", {}).items()
    }
    out["gradient_checks"] = {
        k: gradient_diagnostics(rows) for k, rows in data.get("gradient_log", {}).items()
    }
    if data.get("refresh4"):
        out["history_effect"] = {name: history_effect(data, name, cohorts, section) for name in MODELS}
    for mode in ("generation", "direct"):
        out[mode] = {name: generation(v) for name, v in data.get(mode, {}).items()}
    if "chat_bins" in data:
        out["chat_ppl"] = {}
        metrics = {}
        for tag, values in data["chat_bins"].items():
            x = np.asarray(values)
            assert x.shape == (8, 32)
            metrics[tag] = x[:, SLICES[section]].mean(1)
            out["chat_ppl"][tag] = float(np.exp(metrics[tag].mean()))
        out["chat_comparisons"] = {}
        for pair in out["generation"][CHAT_MODELS[0]]["paired"]:
            a, b = pair.split("/")
            out["chat_comparisons"][pair] = contrast((metrics[a] - metrics[b])[None, :])
    if data.get("direct"):
        out["direct_minus_thinking"] = {}
        for name, b in data["generation"].items():
            a = data["direct"][name]
            assert a["columns"] == b["columns"] and a["question_ids"] == b["question_ids"]
            shifts = {}
            for tag in CHAT:
                d = np.asarray(a["items"][tag]) - np.asarray(b["items"][tag])
                shifts[tag] = {}
                for field in ("correct", "submitted", "aux_correct", "cap", "tokens"):
                    diff = d[:, a["columns"].index(field)] * (1 if field == "tokens" else 100)
                    shifts[tag][field] = dict(
                        difference=float(diff.mean()), interval=ci(boot(diff[None, :]))
                    )
            out["direct_minus_thinking"][name] = shifts
    for key in ("bptt", "raon_bptt"):
        out[key] = temporal_stats(data.get(key, {}), section)
    for k, v in data.get("extended", {}).items():
        out["extrapolation"][k] = np.exp(v).tolist()
    if data.get("qwen_context"):
        out["qwen_context"] = {}
        for part, methods in data["qwen_context"].items():
            target = out["qwen_context"][part] = {}
            reference = methods["A_short"]
            for method, v in methods.items():
                assert len(v["long"]) == len(v["suffix"]) == 8 and len(v["means"]) == 5
                if part == "test":
                    assert v["means"] == data["extended"][method]
                assert abs(np.mean(v["long"]) - v["means"][-1]) < 1e-10
                result = target[method] = dict(ppl=np.exp(v["means"]).tolist())
                for z in ("long", "suffix"):
                    delta = np.array(v[z]) - np.array(reference[z])
                    result[z + "_ppl"] = float(np.exp(np.mean(v[z])))
                    result[z + "_gain"] = float(-100 * np.expm1(delta.mean()))
                    result["wins_" + z] = int((delta < 0).sum())
                result["gap_pp"] = result["long_gain"] - result["suffix_gain"]
                result["long_vs_suffix"] = float(
                    -100 * np.expm1(np.mean(v["long"]) - np.mean(v["suffix"]))
                )
                fp = methods["fp32"]
                result["interaction_nll"] = float(
                    np.mean(v["long"])
                    - np.mean(v["suffix"])
                    - np.mean(fp["long"])
                    + np.mean(fp["suffix"])
                )
    if "raon_handoff" in data:
        x = {k: np.asarray(rows, "d") for k, rows in data["raon_handoff"].items()}
        x.update(
            {
                k: np.asarray(rows, "d")
                for k, rows in data["quality"][MODELS[1]]["late"].items()
                if k in CHAT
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
    if "raon_streams" in data:
        out["raon_streams"] = {}
        for part in ("test", "validation", "pooled"):
            out["raon_streams"][part] = {}
            groups = ("test", "validation") if part == "pooled" else (part,)
            for method in data["raon_streams"]["test"]:
                z = np.array([data["raon_streams"][k][method] for k in groups])
                assert z.shape == (len(groups), 128)
                out["raon_streams"][part][method] = dict(
                    full=float(np.exp(z.mean())),
                    quarters=np.exp(z.reshape(-1, 4, 32).mean((0, 2))).tolist(),
                    tails=np.exp(z.reshape(-1, 4, 32)[:, :, -8:].mean((0, 2))).tolist(),
                )
    if data.get("raon_suffix"):
        out["raon_context"] = {}
        for part, parts in (
            ("test", ["test"]),
            ("validation", ["validation"]),
            ("pooled", ["test", "validation"]),
        ):
            d = out["raon_context"][part] = {}
            for name, chunks in (("last4", 8), ("last16", 32)):
                d[name] = {}

                def loss(k, mode):
                    return float(np.mean([data[mode][p][k][-chunks:] for p in parts]))

                for method in data["raon_suffix"]["test"]:
                    a, b = [loss(method, m) for m in ("raon_streams", "raon_suffix")]
                    p, q = [loss("A_short", m) for m in ("raon_streams", "raon_suffix")]
                    long_gain = float(-100 * np.expm1(a - p))
                    suffix_gain = float(-100 * np.expm1(b - q))
                    d[name][method] = dict(
                        long_ppl=float(np.exp(a)),
                        suffix_ppl=float(np.exp(b)),
                        long_gain=long_gain,
                        suffix_gain=suffix_gain,
                        gap_pp=long_gain - suffix_gain,
                        long_vs_suffix=float(-100 * np.expm1(a - b)),
                        interaction_nll=a
                        - b
                        - loss("fp32", "raon_streams")
                        + loss("fp32", "raon_suffix"),
                    )
    return out


def collect(results):
    """Assemble data from the on-device run. Each phase is timed once."""
    results = Path(results)
    data = dict(
        code_sha256=code_hash(),
        quality={},
        generation={},
        bptt={},
        extended={},
        raon_streams={},
        calibration={},
        training={},
        gradient_log={},
        records=[],
        total_fits=0,
        seed=SEED,
        bootstrap_draws=N,
        units=dict(
            raon_handoff="mean NLL per 4K suffix in Raon B. fp_* enables the named adapter only after the 12544-token FP32 prefix. c16_off disables the 16K adapter there. adapt_fp32 keeps the adapter and never rounds.",
            bins="mean next-token NLL in nats per consecutive 512 predictions",
            late="mean NLL of the same final 4096 predictions after a 12544-token warm prefix",
            extended="mean NLL in the final 4096 predictions at 16, 32, 64, 128 and 256 Ki tokens",
            raon_streams="mean NLL in each of 128 consecutive 512-token blocks after 256 initial inputs, two source splits",
            training="One record per primary fit. Time in seconds and peak MLX memory in decimal GB. Each boundary loads the preceding packed state.",
            gradient_log="One entry per 16K update. Gradient norm before clipping, KL loss, cumulative seconds and peak decimal GB. First-step blocks record KL and packed state digests. Boundary norms cover the 31 noninitial block inputs of the full backward pass.",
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
        assert len(history) == (20 if path.parent.name == "temporal" else 128)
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
        data["training"][label] = {}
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
                data["training"][label][tag] = fit_summary(rows["history"])
                first.append(fits(file))
            uses = [1, 2, 3] + ([6] if g == "A" else [5] if label == MODELS[1] and g == "B" else [])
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

    def read_temporal(root, key, label):
        data[key] = {}
        data["gradient_log"][key] = {}
        for order in ("forward", "reverse"):
            times = []
            vals = {}
            histories = {}
            for mode in ("reset", "detach", "full"):
                tag = order + "_" + mode
                path = root / "temporal" / (tag + ".json")
                histories[mode] = read(path)["history"]
                times.append(fits(path))
                vals[mode] = read_scores(root, tag, "main", times)
            data[key][order] = vals
            data["gradient_log"][key][order] = collect_gradients(histories)
            string = "ABCDE" if order == "forward" else "EDCBA"
            phase(
                label + " · gradient horizon, " + string,
                label + " · 역전파 길이, " + string,
                times,
                [4],
                3,
            )

    read_temporal(results, "bptt", "Qwen Base")
    reference = None
    data["direct"] = {}
    for label, root in zip(CHAT_MODELS, (results / "chat", results / "raon")):
        if root == results / "chat":
            times = [fits(root / "adapters" / (tag + ".json")) for tag in CHAT if tag.startswith("B_")]
            phase("Qwen Chat · B, three training runs", "Qwen 대화 모델 · B, 학습 3회", times, [5], 3)
            times = []
            data["chat_bins"] = {tag: read_scores(root, tag, "main", times) for tag in CHAT}
            phase("Qwen Chat · 16K evaluation", "Qwen 대화 모델 · 16K 평가", times, [5])
        fields = "tokens cap closed submitted correct aux_submitted aux_correct duplicate grams".split()
        for mode, en, ko in (
            ("generation", "thinking on", "생각하기 켬"),
            ("direct", "thinking off", "생각하기 끔"),
        ):
            records = {}
            prompt = None
            for tag in CHAT:
                run = read(root / mode / (tag + ".json"))
                assert run["config"]["cap"] == 2048 and len(run["items"]) == 128
                assert run["config"]["thinking"] == (mode == "generation")
                if mode == "direct":
                    pre = read(root / "generation" / (tag + ".json"))
                    assert run["config"] == dict(pre["config"], thinking=False)
                idx = [row["index"] for row in run["items"]]
                if reference is None:
                    reference = idx
                assert idx == reference and len(set(idx)) == 128
                p = [r["prompt_sha"] for r in run["items"]]
                if prompt is None:
                    prompt = p
                assert p == prompt
                records[tag] = [[int(row[k]) for k in fields] for row in run["items"]]
                phase(
                    f"{label} · GSM8K, {en}, {tag}",
                    f"{label} · GSM8K, {ko}, {tag}",
                    run["timings"],
                    [5],
                )
            data[mode][label] = dict(question_ids=idx, columns=fields, items=records)
    times = []
    for tag in ("fp32", "ptq", "ptq5", "A_short", "A_c4", "A_c16"):
        f = results / "extrapolation" / (tag + ".npz")
        with np.load(f) as a:
            assert a["ends"].tolist() == [16384, 32768, 65536, 131072, 262144] and a["nll"].shape == (
                5,
                4096,
            )
            history = json.loads(str(a["history"]))
            assert len(history) == 512 and history[-1]["kv_bytes"] == 3 * 2**30
            data["extended"][tag] = a["nll"].mean(1, dtype="d").tolist()
            times.append(from_end(f, history[-1]["elapsed"]))
    phase("Qwen Base · 256K, six runs", "Qwen Base · 256K, 6회", times, [6])
    for part in ("test", "validation"):
        times = []
        rows = {}
        hashes = set()
        for tag in ("fp32", "ptq", "ptq5", "A_short", "A_c4", "A_c16"):
            f = results / "raon" / "long" / part / (tag + ".npz")
            with np.load(f) as z:
                assert int(z["warm"]) == 256 and int(z["unit"]) == 512
                assert str(z["part"]) == part and str(z["method"]) == tag
                hashes.add(str(z["text_sha"]))
                x = z["nll"].astype("d")
                assert x.shape == (65536,) and np.isfinite(x).all()
                history = json.loads(str(z["history"]))
                assert len(history) == 129 and history[-1]["kv_bytes"] == 122880 * (65536 + 256)
                clocks = dict(start=str(z["start"]), seconds=history[-1]["seconds"])
                times.append(clocks)
                rows[tag] = x.reshape(128, 512).mean(1).tolist()
        assert len(hashes) == 1
        data["raon_streams"][part] = rows
        phase(f"Raon · 64K {part}, six runs", f"Raon · 64K {part}, 6회", times, [6])
    pair = results / "qwen_long_pair"
    layout = read(pair / "layout.json")
    data["qwen_context"] = {}
    data["units"]["qwen_context"] = (
        "Final 4K block means (eight groups of 512) with all context vs a fresh 16K stream. Validation long means at 16K, 32K, 64K, 128K, 255K."
    )
    suffix_time, validation_time = [], []
    for part, target in [("test", 262144), ("validation", 261120)]:
        d = data["qwen_context"][part] = {}
        l = layout[part]
        assert l["input_length"] == target and l["short_start"] == target - 16384
        for tag in data["extended"]:
            stream = (results / "extrapolation") if part == "test" else (pair / part / "long")
            lf, sf = stream / (tag + ".npz"), pair / part / "suffix" / (tag + ".npz")
            with np.load(lf) as a, np.load(sf) as b:
                assert str(a["key"]) == str(b["key"])
                assert (
                    str(a["text_sha"]) == l["full_text_sha"]
                    and str(b["text_sha"]) == l["short_text_sha"]
                )
                assert a["ends"].tolist() == [16384, 32768, 65536, 131072, target]
                assert b["ends"].tolist() == [16384]
                assert str(b["last_targets_sha"]) == l["last_targets_sha"]
                if part == "validation":
                    assert str(a["last_targets_sha"]) == l["last_targets_sha"]
                    history = json.loads(str(a["history"]))
                    assert len(history) == 510 and history[-1]["kv_bytes"] == 12288 * target
                    validation_time.append(from_end(lf, history[-1]["elapsed"]))
                history = json.loads(str(b["history"]))
                assert len(history) == 32 and history[-1]["kv_bytes"] == 12288 * 16384
                suffix_time.append(from_end(sf, history[-1]["elapsed"]))
                d[tag] = dict(
                    means=a["nll"].astype("d").mean(1).tolist(),
                    long=a["nll"][-1].astype("d").reshape(8, 512).mean(1).tolist(),
                    suffix=b["nll"][-1].astype("d").reshape(8, 512).mean(1).tolist(),
                )
    phase(
        "Qwen Base · matched 16K, two texts",
        "Qwen Base · 같은 끝부분의 16K, 원문 2개",
        suffix_time,
        [6],
    )
    phase("Qwen Base · validation 255K", "Qwen Base · 검증 자료 255K", validation_time, [6])
    read_temporal(results / "raon", "raon_bptt", "Raon")
    times = []
    data["raon_suffix"] = {}
    data["units"]["raon_suffix"] = (
        "32 means over 512 predictions after a fresh 256-token warmup, matching the last 16,384 targets of the corresponding Raon 64K stream."
    )
    for part in ("test", "validation"):
        rows = data["raon_suffix"][part] = {}
        targets = set()
        for tag in data["raon_streams"][part]:
            path = results / "raon/long_suffix" / part / (tag + ".npz")
            source = results / "raon/long" / part / (tag + ".npz")
            with np.load(path) as s, np.load(source) as a:
                assert str(a["text_sha"]) == str(s["full_source_sha"]) and str(a["key"]) == str(
                    s["key"]
                )
                assert int(s["first_input"]) == 49152 and int(s["warm"]) == 256
                assert s["nll"].shape == (16384,) and np.isfinite(s["nll"]).all()
                targets.add(str(s["tail_targets_sha"]))
                hist = json.loads(str(s["history"]))
                assert len(hist) == 33 and hist[-1]["kv_bytes"] == 122880 * 16640
                times.append(dict(start=str(s["start"]), seconds=hist[-1]["seconds"]))
                rows[tag] = s["nll"].astype("d").reshape(32, 512).mean(1).tolist()
        assert len(targets) == 1
    phase("Raon · matched 16K, two texts", "Raon · 같은 끝부분의 16K, 원문 2개", times, [6])
    data["refresh4"] = {}
    for label, root in zip(MODELS, (results, results / "raon")):
        data["refresh4"][label] = {}
        times = []
        for c in "ABCDE":
            tag = c + "_refresh4"
            path = root / "adapters" / (tag + ".json")
            train = read(path)
            ref = read(root / "adapters" / (c + "_refresh.json"))
            assert train["config"] == dict(ref["config"], arm="refresh4", segment=4096)
            assert train["config"]["extra_shadow_bytes"] == 18874368
            for i, step in enumerate(train["history"]):
                assert step["offset"] == i % 8 * 512
                assert step["in_sha"] == (train["history"][i - 1]["out"] if i % 8 else None)
                if i < 8:
                    assert all(step[k] == ref["history"][i][k] for k in ("loss", "gnorm", "out"))
            times.append(fits(path))
            data["refresh4"][label][tag] = read_scores(root, tag, "main", times)
        phase(
            f"{label} · 4K re-encoding, five fits and tests",
            f"{label} · 4K 재압축, 학습 5회와 평가",
            times,
            [2],
            5,
        )
    assert data["total_fits"] == 65
    data["temporal_intervals"] = temporal_intervals(data)
    # Percentile limits for the site. JS recomputes selected point estimates.
    data["intervals"] = {
        label: {k: v["interval"] for k, v in summarize(root, "ABCDE", "full")["comparisons"].items()}
        for label, root in data["quality"].items()
    }
    data["item_intervals"] = item_intervals(data["generation"])
    data["direct_intervals"] = item_intervals(data["direct"])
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
    for name, hist in out.get("history_effect", {}).items():
        print(name, "PPL after re-encoding in 4K QAT", hist["ppl"]["refresh4"])
        for a in ("c4/refresh4", "c16/refresh"):
            v = hist["comparisons"][a]
            print(a, "PPL reduction", v["reduction_pct"], "%", v["interval"])
    if "raon_handoff" in out:
        print("Raon B · last 4K after a 12544-token FP32 prefix", out["raon_handoff"]["ppl"])
    for key, model in (("bptt", "Qwen Base"), ("raon_bptt", "Raon")):
        for name, s in out[key].items():
            print(model, name, s["ppl"])
            if key in out["gradient_checks"]:
                w = out["gradient_checks"][key][name]
                print(
                    "  first gradient ratio",
                    round(w["first_ratio"], 4),
                    "steps clipped",
                    {k: v["clipped"] for k, v in w["methods"].items()},
                )
            for pair in ("detach_vs_reset", "full_vs_detach"):
                op = s[pair]
                print(" ", pair, "reduction", round(op["reduction_pct"], 4), "%", op["interval"])
    if "chat_ppl" in out:
        print("Qwen Chat, teacher-forced PPL", out["chat_ppl"])
    for mode in ("generation", "direct"):
        for name, s in out[mode].items():
            print("\n" + name, "GSM8K, B only, thinking", mode == "generation")
            for k, v in s["methods"].items():
                print(" ", k, v["correct"], "correct,", v["capped"], "capped")
    for name, x in out["extrapolation"].items():
        print("Qwen Base", name, "256K tail", round(x[-1], 4))
    for part, values in out.get("qwen_context", {}).items():
        for name, v in values.items():
            print(
                "Qwen Base",
                part,
                name,
                "tail PPL with full vs final 16K context",
                round(v["long_ppl"], 4),
                round(v["suffix_ppl"], 4),
            )
    for part, values in out.get("raon_streams", {}).items():
        for name, v in values.items():
            print("Raon", part, name, "64K PPL", round(v["full"], 4), "tail", round(v["tails"][-1], 4))


if __name__ == "__main__":
    main()
