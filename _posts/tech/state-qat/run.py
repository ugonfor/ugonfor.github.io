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


def matched_reads(data, model, cohorts, section):
    """Count the inputs reading rounded state, with the same evaluation prefix for every method."""
    primary = data["quality"][model]["bins"]
    extra = data["warmup"][model]
    bins = {**primary, **data["refresh4"][model], **extra}
    resets = {
        "short": 128,
        "warm16": 128,
        "warm4": 128,
        "refresh4": 16,
        "c4": 16,
        "refresh": 4,
        "c16": 4,
    }
    prefix = {"warm16": 16, "warm4": 4}
    readings = {k: 65536 - n * prefix.get(k, 128) for k, n in resets.items()}
    losses = {}
    out = dict(reads=readings, ppl={}, pairs={})
    for name in resets:
        x = np.array([bins[c + "_" + name] for c in cohorts])
        assert x.shape == (len(cohorts), 8, 32)
        losses[name] = x[:, :, SLICES[section]].mean(2)
        out["ppl"][name] = float(np.exp(losses[name].mean()))
    pairs = [("warm4", "warm16")]
    for short, refresh, carry in (("warm16", "refresh4", "c4"), ("warm4", "refresh", "c16")):
        assert readings[short] == readings[refresh] == readings[carry]
        pairs.extend(
            ((short, "short"), (carry, short), (refresh, short), (carry, refresh), (carry, "short"))
        )
    for trial, ref in pairs:
        v = losses[trial] - losses[ref]
        out["pairs"][trial + "/" + ref] = dict(
            **contrast(v),
            by_cohort={c: float(-100 * np.expm1(v[i].mean())) for i, c in enumerate(cohorts)},
        )
    return out


def read_switch(results):
    data = {}
    for label in ("Qwen", "Raon"):
        methods = data[label] = {}
        ids = set()
        for name in ("ptq", "B_short", "B_c4", "B_c16", "switch"):
            with np.load(results / "switch" / label / (name + ".npz")) as z:
                ids.add(str(z["text_hash"]))
                assert int(z["start"]) == 4 * 16641 and int(z["boundary"]) == (
                    4352 if name == "switch" else -1
                )
                assert z["nll"].shape == z["top"].shape == (8, 16384)
                assert z["states"].shape == (8, 33) and len(set(z["states"].ravel())) == 264
                methods[name] = z["nll"].astype("d").reshape(8, 32, 512).mean(2).tolist()
                if name == "B_short":
                    reference = {k: z[k] for k in ("states", "top", "nll")}
                if name == "switch":
                    for k, end in (("nll", 4096), ("top", 4096), ("states", 9)):
                        assert np.array_equal(reference[k][:, :end], z[k][:, :end])
        assert len(ids) == 1
    return data


def switch_summary(data):
    out = {}
    sections = {
        "full": slice(None),
        "first4k": slice(0, 8),
        "after512": slice(8, 9),
        "remaining": slice(8, None),
        "last4k": slice(-8, None),
    }
    for label, methods in data.items():
        model = out[label] = {}
        for segment, span in sections.items():
            nll = {name: np.array(vals)[:, span].mean(1)[None, :] for name, vals in methods.items()}
            pairs = {}
            for a, b in (
                ("switch", "B_c16"),
                ("switch", "B_c4"),
                ("switch", "B_short"),
                ("switch", "ptq"),
                ("B_c16", "B_short"),
            ):
                pairs[a + "/" + b] = contrast(nll[a] - nll[b])
            model[segment] = dict(
                ppl={name: float(np.exp(x.mean())) for name, x in nll.items()}, comparisons=pairs
            )
    return out


def read_lookup(results, raon=False):
    """Greedy retrieval at two input lengths, with 16 queries per document."""
    out = {}
    query_order = None
    sizes = [16384, 32768]
    trained = results / "chat"
    if raon:
        sizes = read(results.parent / "reference/raon-lookup.json")["lengths"]
        assert sizes in ([16384], [16384, 32768])
        results = trained = results / "raon"
    for length in sizes:
        front = None
        summary = out[str(length)] = {}
        for tag in CHAT:
            doc = read(results / "recall" / str(length) / (tag + ".json"))
            cfg = doc["config"]
            assert cfg["key"] == read(trained / "generation" / (tag + ".json"))["config"]["key"]
            assert cfg == dict(
                name=tag,
                length=length,
                seed=435701,
                key=cfg["key"],
                cap=64,
                warmup=256,
                batch=1 if raon else 4,
            )
            banks = doc["banks"]
            assert [b["document"] for b in banks] == list(range(8))
            ids = [b["front_sha"] for b in banks]
            queries = [[x["query_sha"] for x in b["items"]] for b in banks]
            if front is None:
                front = ids
            if query_order is None:
                query_order = queries
            assert front == ids and len(set(ids)) == 8 and queries == query_order
            assert len(set(b["matrix_sha"] for b in banks)) == (1 if tag == "fp32" and not raon else 8)
            if raon:
                assert all(
                    b["matrix_bytes"] == (18874368 if tag == "fp32" else 2359296)
                    and b["kv_bytes"] == length * 122880
                    for b in banks
                )
            records = summary[tag] = []
            for b in banks:
                assert [v["position"] for v in b["items"]] == [
                    (2 * i + 1) * length // 32 for i in range(16)
                ]
                assert all(
                    0 <= v["tokens"] <= 64
                    and (not v["strict"] or v["correct"])
                    and (not v["cap"] or v["tokens"] == 64)
                    for v in b["items"]
                )
                records.append([[int(v[k]) for k in ("correct", "strict", "cap")] for v in b["items"]])
    return out


def lookup_summary(items):
    out = {}
    for length, methods in items.items():
        row = out[length] = dict(methods={}, paired={})
        outcomes = {}
        extra = {}
        for k, records in methods.items():
            x = np.asarray(records, dtype="d")
            assert x.shape == (8, 16, 3) and np.all((x == 0) | (x == 1))
            hit = outcomes[k] = x[:, :, 0]
            extra[k] = {
                "strict": x[:, :, 1],
                "cap": x[:, :, 2],
                "ended_correct": x[:, :, 0] * (1 - x[:, :, 2]),
            }
            row["methods"][k] = dict(
                correct=int(hit.sum()),
                strict=int(x[:, :, 1].sum()),
                ended_correct=int(extra[k]["ended_correct"].sum()),
                cap=int(x[:, :, 2].sum()),
                first_half=int(hit[:, :8].sum()),
                second_half=int(hit[:, 8:].sum()),
            )
        for a, b in [
            ("B_c16", "B_short"),
            ("B_c16", "ptq"),
            ("B_c4", "B_short"),
            ("B_c4", "ptq"),
            ("B_short", "ptq"),
            ("B_c16", "B_c4"),
            ("B_c16", "fp32"),
        ]:
            delta = outcomes[a] - outcomes[b]
            row["paired"][a + "/" + b] = dict(
                accuracy_pp=float(100 * delta.mean()),
                interval=ci(100 * boot(delta.mean(1)[None, :])),
                win=int((delta > 0).sum()),
                loss=int((delta < 0).sum()),
            )
            for key in ("strict", "cap", "ended_correct"):
                x = extra[a][key] - extra[b][key]
                row["paired"][a + "/" + b][key] = dict(
                    difference_pp=float(100 * x.mean()), interval=ci(100 * boot(x.mean(1)[None, :]))
                )
    return out


def exchange_summary(data, cohorts, section):
    """Exchange parameters within each set, then average over both exchange orders."""
    arrays = {}
    for k in ("short", "c16", "long_channels", "long_gates"):
        base = data["exchange_bins"] if k.startswith("long_") else data["quality"][MODELS[0]]["bins"]
        arrays[k] = np.asarray([base[c + "_" + k] for c in cohorts])[:, :, SLICES[section]].mean(2)
    s, both, c, g = arrays.values()
    out = dict(
        ppl={k: float(np.exp(x.mean())) for k, x in arrays.items()}, comparisons={}, contributions={}
    )
    for a, b in (
        ("long_gates", "short"),
        ("long_channels", "short"),
        ("c16", "short"),
        ("long_channels", "long_gates"),
        ("long_channels", "c16"),
        ("long_gates", "c16"),
    ):
        out["comparisons"][a + "/" + b] = contrast(arrays[a] - arrays[b])
    for key, x in {
        "gate": (s - g + c - both) / 2,
        "channel": (s - c + g - both) / 2,
        "total": s - both,
        "interaction": both - g - c + s,
    }.items():
        out["contributions"][key] = dict(nll=float(x.mean()), interval=ci(boot(x)))
    return out


BASE_ARMS = ("fp32", "ptq", "short", "c4", "c16", "refresh")
BASE_CASES = {
    "short": (64, 512, 512, 8, 384),
    "early": (192, 256, 16896, 16, 1024),
    "late": (192, 16384, 16896, 16, 1024),
}


def read_base_gsm(results, chat_ids):
    """Keep only question IDs and numeric outcomes. No generation timings were logged here."""
    out = {}
    permutation = np.random.default_rng(SEED).permutation(1319)
    assert permutation[320:448].tolist() == chat_ids
    fields = "tokens cap submitted correct duplicate grams".split()
    seen = {}
    for mode, (skip, start, total, batch, limit) in BASE_CASES.items():
        idx = permutation[skip : skip + 128].tolist()
        answers = out[mode] = dict(
            question_ids=idx,
            columns=fields,
            items={},
            prefix=total,
            start=start,
            batch=batch,
            limit=limit,
        )
        for arm in BASE_ARMS:
            if mode == "late" and arm == "fp32":
                continue
            key = arm if arm in ("fp32", "ptq") else "A_" + arm
            record = read(results / "generation" / mode / (key + ".json"))
            cfg, raw = record["config"], record["items"]
            assert all(
                cfg[k] == v
                for k, v in dict(
                    mode=mode,
                    name=key,
                    skip=skip,
                    start=start,
                    prefix=total,
                    batch=batch,
                    limit=limit,
                    seed=SEED,
                ).items()
            )
            assert [x["index"] for x in raw] == idx
            identity = (cfg["common"], cfg["tokens_sha"])
            assert seen.setdefault(skip, identity) == identity
            assert bool(cfg["common"]) == (mode != "short")
            compact = answers["items"][arm] = []
            for v in raw:
                length = v["tokens"]
                assert 0 < length <= limit and v["stop"] in ("answer", "stop", "limit")
                assert (v["stop"] != "limit" or length == limit) and (not v["correct"] or v["parsed"])
                assert v["grams"] == max(0, length - 3) and 0 <= v["duplicate"] <= v["grams"]
                assert v["rep"] == v["duplicate"] / max(1, v["grams"])
                compact.append(
                    [
                        length,
                        int(v["stop"] == "limit"),
                        int(v["parsed"]),
                        int(v["correct"]),
                        v["duplicate"],
                        v["grams"],
                    ]
                )
    return out


def base_gsm(root):
    def paired(a, b):
        delta = a["correct"] - b["correct"]
        return dict(
            difference_pp=float(delta.mean() * 100),
            interval=ci(boot(delta[None, :]) * 100),
            gains=int((delta > 0).sum()),
            losses=int((delta < 0).sum()),
            paired_exact_p=sign_test(delta),
            both=int((a["correct"] * b["correct"]).sum()),
        )

    out = {}
    raw = {}
    for mode in BASE_CASES:
        rows = root[mode]
        x = raw[mode] = {}
        result = out[mode] = dict(methods={}, paired={})
        for k in BASE_ARMS:
            rec = root["early"] if mode == "late" and k == "fp32" else rows
            assert rows["question_ids"] == rec["question_ids"] and len(rec["items"][k]) == 128
            v = x[k] = dict(zip(rec["columns"], np.asarray(rec["items"][k], dtype="d").T))
            result["methods"][k] = dict(
                correct=int(v["correct"].sum()),
                submitted=int(v["submitted"].sum()),
                cap=int(v["cap"].sum()),
                avg_tokens=float(v["tokens"].mean()),
                rep_pct=float(100 * (v["duplicate"] / np.maximum(1, v["grams"])).mean()),
            )
        for k, ref in PAIRS + (("c16", "fp32"),):
            if ref in BASE_ARMS:
                result["paired"][k + "/" + ref] = paired(x[k], x[ref])
    assert root["early"]["question_ids"] == root["late"]["question_ids"]
    out["early_minus_late"] = {k: paired(raw["early"][k], raw["late"][k]) for k in BASE_ARMS}
    # Exploratory contrast after seeing the score changes with re-encoding.
    changes = out["timing_effect"] = {}
    for pair in out["early"]["paired"]:
        trial, ref = pair.split("/")
        a, b = [v[trial]["correct"] - v[ref]["correct"] for v in [raw["early"], raw["late"]]]
        x = 100 * (a - b)
        changes[pair] = dict(
            early_pp=float(100 * a.mean()),
            late_pp=float(100 * b.mean()),
            interaction_pp=float(x.mean()),
            interval=ci(boot(x[None, :])),
        )
    return out


def packed_diagnostics(data):
    """Summaries over matched spans. First compare two call shapes, then measure
    recurrent error on the live projections of each model variant separately.
    """
    out = dict(call_shapes={}, models={})
    for method, record in data["call_shapes"].items():
        row = out["call_shapes"][method] = {}
        for part in ("full", "tail"):
            idx = SLICES[part]
            y = np.asarray(data["quality"][MODELS[0]]["bins"][method])[:, idx]
            a = np.asarray(record["bins"])[:, idx]
            flips = np.asarray(record["flips"])[:, idx]
            assert y.shape == a.shape == flips.shape and y.shape[0] == 8
            row[part] = dict(
                main_ppl=float(np.exp(y.mean())),
                split_ppl=float(np.exp(a.mean())),
                shift_pct=float(100 * np.expm1((a - y).mean())),
                flipped_pct=float(100 * flips.mean() / 512),
            )
    for label, items in data["local_moments"].items():
        models = out["models"][label] = dict(methods={}, pairs={})
        metrics = {}
        for name, vals in items.items():
            # The state is measured after 16K predictions. For the readout
            # integrate every token over the last 4K, before output gating.
            x, y = np.asarray(vals["state"]), np.asarray(vals["output"])
            assert (
                x.shape == (8, 5) and y.shape == (8, 4) and (x[:, 0] > 0).all() and (y[:, 0] > 0).all()
            )
            score = metrics[name] = dict(
                single=100 * np.sqrt(x[:, 3] / x[:, 0]),
                state=100 * np.sqrt(x[:, 2] / x[:, 0]),
                recoded_state=100 * np.sqrt(x[:, 4] / x[:, 0]),
                readout=100 * np.sqrt(y[:, 2] / y[:, 0]),
                recoded_readout=100 * np.sqrt(y[:, 3] / y[:, 0]),
            )
            s = data["call_shapes"] if label == MODELS[0] else data["quality"][label]["bins"]
            loss = np.array(s[name]["bins"] if label == MODELS[0] else s[name])
            assert loss.shape == (8, 32)
            row = models["methods"][name] = {k + "_pct": float(v.mean()) for k, v in score.items()}
            row["ppl"] = float(np.exp(loss[:, -8:].mean()))
        for a, b in (
            ("A_c16", "A_short"),
            ("A_c4", "A_short"),
            ("A_c16", "ptq"),
            ("A_c4", "ptq"),
            ("A_c16", "A_c4"),
            ("A_c16", "A_refresh"),
            ("A_short", "ptq"),
        ):
            differences = models["pairs"][a + "/" + b] = {}
            for k in metrics[a]:
                delta = metrics[b][k] - metrics[a][k]
                differences[k] = dict(
                    reduction_pp=float(delta.mean()),
                    wins=int((delta > 0).sum()),
                    interval=ci(boot(delta[None, :])),
                )
    return out


def pack_results(results, data):
    methods = ("ptq", "A_short", "A_c4", "A_c16", "A_refresh")
    data["units"]["call_shapes"] = (
        "Qwen A. Per-block NLL means and top-token changes per block of 512 in 33 calls versus one. The first call holds 256 warmup tokens."
    )
    data["units"]["local_moments"] = (
        "Per span, sums of squares over heads, layers and channels. State at the final boundary: FP32 reference, actual, difference, one-shot error and re-encoded error. Output over the last 4K: FP32 reference, actual, difference and re-encoded error. All use the same per-layer student projections."
    )
    data["call_shapes"] = {}
    for name in ("fp32", *methods):
        with (
            np.load(results / "segmented" / (name + ".npz")) as a,
            np.load(results / "scores/main" / (name + ".npz")) as b,
        ):
            assert str(a["key"]) == str(b["key"]) and str(a["text_hash"]) == str(b["text_hash"])
            assert a["states"].shape == (8, 33) and len(set(a["states"].ravel())) == 264
            assert a["nll"].shape == b["nll"].shape == a["top"].shape == b["top"].shape == (8, 16384)
            data["call_shapes"][name] = dict(
                bins=a["nll"].astype("d").reshape(8, 32, 512).mean(2).tolist(),
                flips=(a["top"] != b["top"]).reshape(8, 32, 512).sum(2).tolist(),
            )
    data["local_moments"] = {}
    lengths = {}
    for label, key in zip(MODELS, ("Qwen", "Raon")):
        source = results / ("segmented" if key == "Qwen" else "raon/scores/main")
        seq = lengths[label] = []
        by_method = data["local_moments"][label] = {}
        for name in methods:
            path = results / "state_error" / key / (name + ".npz")
            with np.load(path) as p, np.load(source / (name + ".npz")) as a:
                assert (
                    p["fields"].tolist()
                    == "s_clean s_live s_error s_once s_restart y_clean y_live y_error y_restart".split()
                )
                assert str(p["key"]) == str(a["key"]) and str(p["text_hash"]) == str(
                    a["text_hash" if key == "Qwen" else "text_sha"]
                )
                assert np.array_equal(p["widths"], data["calibration"][label])
                assert p["states"].shape == (8, 33) and np.array_equal(p["states"], a["states"])
                x = p["stats"].astype("d").reshape(8, 32, 288, 9)
                assert np.isfinite(x).all() and (x >= 0).all()
                np.testing.assert_array_equal(x[:, 0, :, 2], x[:, 0, :, 4])
                np.testing.assert_array_equal(x[:, 0, :, 7], x[:, 0, :, 8])
                by_method[name] = dict(
                    state=x[:, -1, :, :5].sum(1).tolist(),
                    output=x[:, -8:, :, 5:].sum(1).sum(1).tolist(),
                )
                seq.append((path, float(p["seconds"].sum())))
    return lengths


def long_tags(groups):
    assert groups and "ABCDE".startswith(groups)
    return BASE + tuple(g + "_" + k for g in groups for k in TRAIN[:3])


def fixed_streams(data, model):
    """Only vary the fitted checkpoints. A and each additional cohort stay visible."""
    groups = data["long_groups"][model]
    parts = ("test", "validation")

    def block(tag, part, count, suffix):
        if model == MODELS[0]:
            assert count == 8
            o = data["qwen_context"][part][tag]["suffix" if suffix else "long"]
        else:
            o = data["raon_suffix" if suffix else "raon_streams"][part][tag][-count:]
        assert len(o) == count
        return np.mean(o)

    def summarize_set(pick, use, count, suffix):
        def series(method):
            tags = [method] if method in BASE else [c + "_" + method for c in pick]
            return np.array([[block(k, p, count, suffix) for p in use] for k in tags])

        x = {k: series(k) for k in BASE + TRAIN[:3]}
        out = dict(ppl={k: float(np.exp(v.mean())) for k, v in x.items()}, comparisons={})
        for a, b in (("c4", "short"), ("c16", "short"), ("c16", "c4"), ("c4", "ptq"), ("c16", "ptq")):
            gap = (x[a] - x[b]).mean(1)
            # T and V are fixed. A draw picks the same training cohort for every
            # method and both texts, so the sampling axis has length len(pick).
            record = dict(
                nll=float(gap.mean()),
                reduction_pct=float(-100 * np.expm1(gap.mean())),
                wins=int((gap < 0).sum()),
                count=int(gap.size),
                minimum=float(-100 * np.expm1(gap.max())),
                maximum=float(-100 * np.expm1(gap.min())),
            )
            if len(gap) == 5:
                record["interval"] = ci(-100 * np.expm1(boot(gap[:, None])))
            out["comparisons"][a + "/" + b] = record
        return out

    spans = {"last4": 8} if model == MODELS[0] else {"full": 128, "last16": 32, "last4": 8}
    out = {}
    for pick in dict.fromkeys([*groups, groups]):
        out[pick] = {}
        for part in (*parts, "pooled"):
            use = parts if part == "pooled" else (part,)
            s = out[pick][part] = {}
            for label, count in spans.items():
                z = s[label] = dict(full=summarize_set(pick, use, count, False))
                if count <= 32:
                    z["suffix"] = summarize_set(pick, use, count, True)
                    z["change_pp"] = {
                        pair: t["reduction_pct"] - z["suffix"]["comparisons"][pair]["reduction_pct"]
                        for pair, t in z["full"]["comparisons"].items()
                    }
    return out


def context_interactions(sets):
    """Summarize A, all measured fits and the follow-up fits without A."""
    groups = max(sets, key=len)
    answer = {}
    for pick in dict.fromkeys(("A", groups, groups[1:])):
        if not pick:
            continue
        out = answer[pick] = {}
        for part, spans in sets["A"].items():
            out[part] = {}
            for region, measures in spans.items():
                z = out[part][region] = {}
                for key in measures["full"]["comparisons"]:

                    def gaps(mode):
                        return np.array(
                            [sets[g][part][region][mode]["comparisons"][key]["nll"] for g in pick]
                        )

                    def gain(v):
                        return -100 * np.expm1(v)

                    x = gaps("full")
                    m = z[key] = dict(
                        reduction_pct=float(gain(x.mean())), wins=int((x < 0).sum()), count=len(x)
                    )
                    if "suffix" in measures:
                        y = gaps("suffix")
                        m.update(
                            short_input_pct=float(gain(y.mean())),
                            additional_gain_pp=float(gain(x.mean()) - gain(y.mean())),
                            additional_gain_nll=float((y - x).mean()),
                        )
                        if len(pick) == 5:
                            # Simultaneous cohort draws for the two histories.
                            a = boot(x[:, None])
                            b = boot(y[:, None])
                            m["pp_interval"] = ci(gain(a) - gain(b))
                            m["nll_interval"] = ci(b - a)
    return answer


def step_size(data, section):
    """Use exactly the same training groups and test texts at both learning rates."""
    r = data["half"]
    groups = r["groups"]
    primary = data["quality"][MODELS[1]]["bins"]

    def load(bins, method):
        x = np.array([bins[c + "_" + method] for c in groups])
        assert x.shape == (len(groups), 8, 32)
        return x[:, :, SLICES[section]].mean(2)

    out = dict(groups=groups, steps=128 * len(groups), methods={}, gap_change={})
    base, half = {}, {}
    for m in TRAIN[:3]:
        base[m] = load(primary, m)
        half[m] = load(r["bins"], m)
        out["methods"][m] = dict(
            base=float(np.exp(base[m].mean())),
            half=float(np.exp(half[m].mean())),
            clipped={lr: sum(vals[c + "_" + m] for c in groups) for lr, vals in r["clips"].items()},
            change=contrast(half[m] - base[m]),
        )
    for a, b in (("c4", "short"), ("c16", "short"), ("c16", "c4")):
        gap = base[a] - base[b]
        small = half[a] - half[b]
        change = -100 * (np.expm1(boot(small)) - np.expm1(boot(gap)))
        left = float(-100 * np.expm1(gap.mean()))
        right = float(-100 * np.expm1(small.mean()))
        out["gap_change"][a + "/" + b] = dict(
            base_pct=left,
            half_pct=right,
            delta_pp=right - left,
            interval=ci(change),
            base=contrast(gap),
            half=contrast(small),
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
        if k not in long_tags("A"):
            continue
        out["extrapolation"][k] = np.exp(v).tolist()
    if data.get("qwen_context"):
        out["qwen_context"] = {}
        for part, methods in data["qwen_context"].items():
            target = out["qwen_context"][part] = {}
            reference = methods["A_short"]
            for method, v in methods.items():
                if method not in long_tags("A"):
                    continue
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
            for method in long_tags("A"):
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

                for method in long_tags("A"):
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
    if data.get("long_groups") and data.get("raon_suffix"):
        out["replications"] = {m: fixed_streams(data, m) for m in MODELS}
        out["long_contrasts"] = {m: context_interactions(s) for m, s in out["replications"].items()}
    if data.get("local_moments"):
        out["diagnostics"] = packed_diagnostics(data)
    if data.get("switch"):
        out["switch"] = switch_summary(data["switch"])
    if data.get("lookup"):
        out["lookup"] = lookup_summary(data["lookup"])
        if "raon_lookup" in data:
            out["raon_lookup"] = lookup_summary(data["raon_lookup"])
        out["exchange"] = exchange_summary(data, cohorts, section)
    if data.get("prefix_math"):
        out["prefix_math"] = base_gsm(data["prefix_math"])
    if data.get("warmup"):
        out["warmup"] = {m: matched_reads(data, m, cohorts, section) for m in MODELS}
    if data.get("half"):
        out["step_size"] = step_size(data, section)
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

    data["long_groups"] = {}
    for label, short in zip(MODELS, ("qwen", "raon")):
        plan = results.parent / "reference" / (short + "-long-groups.json")
        groups = read(plan)["groups"] if plan.exists() else "A"
        data["long_groups"][label] = groups
    qt, rt = [long_tags(data["long_groups"][model]) for model in MODELS]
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
            uses = [1, 2, 3]
            if g in data["long_groups"][label]:
                uses.append(6)
            if (label == MODELS[1] and g == "B") or (label == MODELS[0] and g == "A"):
                uses.append(5)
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
            phase(
                "Qwen Chat · B, three training runs", "Qwen 대화 모델 · B, 학습 3회", times, [5, 6], 3
            )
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
    for tag in qt:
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
    phase(f"Qwen Base · 256K, {len(qt)} runs", f"Qwen Base · 256K, {len(qt)}회", times, [6])
    for part in ("test", "validation"):
        times = []
        rows = {}
        hashes = set()
        for tag in rt:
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
        phase(f"Raon · 64K {part}, {len(rt)} runs", f"Raon · 64K {part}, {len(rt)}회", times, [6])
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
    reference_path = results.parent / "reference"
    plan = reference_path / "learning-rate.json"
    if plan.is_file():
        pick = read(plan)["groups"]
        assert pick in ("C", "CD", "CDE")
        data["half"] = dict(groups=pick, bins={}, clips={"base": {}, "half": {}})
        data["units"]["half"] = (
            "Raon. Matched 0.002 (half) and 0.004 (base) training. Clipped updates out of 128 per checkpoint, and means over 512 evaluation targets."
        )
        root = results / "raon"
        h = root / "half"
        assert (h / "ptq.npy").read_bytes() == (root / "ptq.npy").read_bytes()
        times = []
        for c in pick:
            for m in TRAIN[:3]:
                tag = c + "_" + m
                base_path = root / "adapters" / (tag + ".json")
                half_path = h / "adapters" / (tag + ".json")
                a, b = read(base_path), read(half_path)
                assert a["config"]["lr"] == 0.004
                assert b["config"] == dict(a["config"], lr=0.002)
                for key in ("loss", "gnorm", "out"):
                    assert a["history"][0][key] == b["history"][0][key]
                for i, t in enumerate(b["history"]):
                    assert t["offset"] == a["history"][i]["offset"]
                    assert t["in_sha"] == (b["history"][i - 1]["out"] if t["offset"] else None)
                for key, f in [("base", a), ("half", b)]:
                    data["half"]["clips"][key][tag] = sum(t["gnorm"] > 1 for t in f["history"])
                times.append(fits(half_path))
                data["half"]["bins"][tag] = read_scores(h, tag, "main", times)
        phase(
            f"Raon · 0.002 learning rate, {pick}",
            f"Raon · 학습률 0.002, {pick}",
            times,
            [2],
            3 * len(pick),
        )
    assert data["total_fits"] == 65 + 3 * len(data.get("half", {}).get("groups", ""))

    for name, events in pack_results(results, data).items():
        phase(
            name + " · state and output error",
            name + " · 행렬과 출력의 오차",
            [from_end(path, s) for path, s in events],
            [3],
        )

    controlled = read(results / "checks" / "isolated.json")
    assert set(controlled) == {"ptq", "A_short", "A_c4", "A_c16", "A_refresh"}
    phase(
        "Qwen Base · split recurrent layers only",
        "Qwen Base · 순환층만 분할",
        list(controlled.values()),
        [3],
    )
    data["isolated"] = {}
    for k, v in controlled.items():
        out = data["isolated"][k] = {
            n: v[n]
            for n in (
                "readouts",
                "words",
                "score_count",
                "top_changed",
                "nll_changed",
                "nll_max",
                "last_matrix_equal",
            )
        }
        out["changed_outputs"] = sum(x["readout_changes"] for x in v["layers"])
        out["changed_words"] = sum(x["word_changes"] for x in v["layers"])

    data["units"]["prefix_math"] = (
        "Qwen Base set A. The short mode uses a separate set of 128 questions. Each early and late pair has the same 16K prefix plus 512-token prompt and uses the same 128 questions. Late FP32 reuses early FP32. No timestamps were saved for this diagnostic."
    )
    data["prefix_math"] = read_base_gsm(results, reference)

    data["units"]["lookup"] = (
        "Qwen Chat set B. For each document and each of sixteen positions in order, numeric correctness, strict textual correctness and cap indicators. Reuse the same queries across input lengths. No timings logged in the data files."
    )
    data["lookup"] = read_lookup(results)
    if (results.parent / "reference/raon-lookup.json").exists():
        data["raon_lookup"] = read_lookup(results, raon=True)
        data["units"]["raon_lookup"] = (
            "Same numeric outcomes as lookup, Raon set B. Same counts and relative positions, model-specific filler tokenization. One query per call."
        )
        events = []
        for length, fields in data["raon_lookup"].items():
            for tag in fields:
                path = results / "raon/recall" / length / (tag + ".json")
                events.append(from_end(path, sum(b["seconds"] for b in read(path)["banks"])))
        phase("Raon · number retrieval", "Raon · 숫자 회상", events, [6])
    data["units"]["exchange_bins"] = (
        "Qwen Base. Exchange gates or channel gains from the 16K fit into the 512 fit from the same training set. Each entry is a mean over 512 scored positions."
    )
    data["exchange_bins"] = {}
    times = []
    for cohort in "ABCDE":
        for part in ("long_channels", "long_gates"):
            name = cohort + "_" + part
            data["exchange_bins"][name] = read_scores(results, name, "main", times)
            with np.load(results / "exchanges" / (name + ".npz")) as changed:
                for k in changed.files:
                    is_long = (part == "long_channels") == (k in ("q", "k", "v"))
                    ref = cohort + ("_c16" if is_long else "_short")
                    with np.load(results / "adapters" / (ref + ".npz")) as fitted:
                        np.testing.assert_array_equal(changed[k], fitted[k])
    phase("Qwen Base · gate and channel exchange", "Qwen Base · 게이트와 채널 교환", times, [2])

    data["units"]["switch"] = (
        "Validation set B adapters. Mean NLL by blocks of 512 on eight validation segments per model. Change only the adapter from 512 to 16K after the first eight scored blocks. No timing records in the score files."
    )
    data["switch"] = read_switch(results)

    if (reference_path / "warmup.json").is_file():
        plan = read(reference_path / "warmup.json")
        assert plan == dict(
            groups="ABCDE", arms={"warm16": 16, "warm4": 4}, resets=128, eval_prefix=256
        )
        data["warmup"] = {}
        data["units"]["warmup"] = (
            "Short QAT with 16 or 4 warmup inputs per 512. Same 256 warmup tokens at evaluation. Means of 512 scored losses."
        )
        for model, root in zip(MODELS, (results, results / "raon")):
            times = []
            data["warmup"][model] = {}
            for group in plan["groups"]:
                name = group + "_short"
                base = read(root / "adapters" / (name + ".json"))
                base_score = root / "scores/main" / (name + ".npz")
                text = "text_hash" if model == MODELS[0] else "text_sha"
                with np.load(base_score) as z:
                    expected = str(z[text])
                for trial, first in plan["arms"].items():
                    tag = group + "_" + trial
                    path = root / "adapters" / (tag + ".json")
                    fit = read(path)
                    assert fit["config"] == dict(base["config"], warmup=first, arm=trial)
                    assert all(row["offset"] == 0 and row["in_sha"] is None for row in fit["history"])
                    times.append(fits(path))
                    with np.load(root / "scores/main" / (tag + ".npz")) as z:
                        assert str(z[text]) == expected and int(z["prefix"]) == plan["eval_prefix"]
                    data["warmup"][model][tag] = read_scores(root, tag, "main", times)
            phase(
                f"{model} · 512 QAT with short warmup",
                f"{model} · 512 QAT의 첫 압축 시점",
                times,
                [2],
                10,
            )
        assert data["total_fits"] == 85 + 3 * len(data.get("half", {}).get("groups", ""))
        data["warmup_limits"] = {
            m: {
                k: p["interval"]
                for k, p in matched_reads(data, m, "ABCDE", "full")["pairs"].items()
                if k in ("c4/warm16", "c16/warm4")
            }
            for m in MODELS
        }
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

    if "replications" in out:
        for model, pick in doc["long_groups"].items():
            stats = out["replications"][model][pick]["pooled"]
            for length in stats:
                print(model, pick, length, "PPL", stats[length]["full"]["ppl"])
                for pair in ["c4/short", "c16/short", "c16/c4"]:
                    info = stats[length]["full"]["comparisons"][pair]
                    print(
                        "  ",
                        pair,
                        "reduction",
                        round(info["reduction_pct"], 4),
                        "%",
                        info.get("interval", ""),
                        "wins",
                        info["wins"],
                        "/",
                        info["count"],
                    )
    if "lookup" in out:
        print("Qwen Base, paired exchange", out["exchange"]["ppl"])
        for size, t in out.get("raon_lookup", {}).items():
            print(
                "Raon, retrieval",
                size,
                "correct out of 128",
                {k: v["correct"] for k, v in t["methods"].items()},
            )
        for size, t in out["lookup"].items():
            print(
                "Qwen Chat, retrieval",
                size,
                "correct out of 128",
                {k: v["correct"] for k, v in t["methods"].items()},
            )
    if "prefix_math" in out:
        for mode in BASE_CASES:
            tb = out["prefix_math"][mode]
            print(
                "Qwen Base A, GSM8K",
                mode,
                "correct out of 128",
                {k: v["correct"] for k, v in tb["methods"].items()},
            )
    for model, stats in out.get("warmup", {}).items():
        print(model, "Equal counts of inputs reading rounded state")
        for k in ("c4/warm16", "c16/warm4", "warm16/short", "warm4/short"):
            z = stats["pairs"][k]
            print("  ", k, round(z["reduction_pct"], 3), z["interval"])
    if "step_size" in out:
        trial = out["step_size"]
        print("Raon matched learning rates 0.004 / 0.002", trial["groups"])
        for method, values in trial["methods"].items():
            print("  ", method, values["base"], values["half"], "clip counts", values["clipped"])


if __name__ == "__main__":
    main()
