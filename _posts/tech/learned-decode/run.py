#!/usr/bin/env python3
"""Can training make the same answer faster?  https://ugonfor.kr/experiments/learned-decode/

Download run.py and results.json into the same directory and run
    python run.py
    python run.py --example 1 --step 2048 --source self
These two commands use only the standard library. For raw observations, training
code, weights, and the commands below, extract learned-decode-reproduction.zip.
    python run.py --audit
    python run.py --replay
    python run.py --extended
    python run.py --retrain ../new-run --seeds 17
"""
from pathlib import Path
import argparse
import hashlib
import json
import math
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "study"))


def load_data():
    data = json.loads((ROOT / "results.json").read_text(encoding="utf-8"))
    digest = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    if digest != data["code_sha256"]:
        raise ValueError("Use run.py and results.json from the same record")
    return data


def overview(d):
    cfg = d["setup"]
    print(f"Seeds {cfg['seeds']} | {len(cfg['test_offsets'])} prompts | "
          f"{cfg['scored']} characters after prefill | {cfg['timed_n']} timed prompts per seed")
    for stage, methods in (("main", ["space", "carry", "joint"]), ("frozen", ["text", "self"])):
        print(f"\n{stage} / committed characters per call")
        print(" step    bpc  correct  distinct-4 " + "".join(f"{m:>9}" for m in methods))
        for t in d[stage]["steps"]:
            q = d[stage]["quality"][str(t)]
            rates = [q["methods"][m]["chars_per_call"] for m in methods]
            print(f"{t:5} {q['bpc']:6.3f} {q['accuracy']:7.1%} {q['distinct4']:10.2f}  "
                  + "".join(f"{v:9.3f}" for v in rates))
        print(" backend   step   method       ms    vs AR   paired 95% interval")
        for b, trials in d[stage]["timings"].items():
            for t in d[stage]["steps"]:
                for m, r in trials[str(t)]["methods"].items():
                    a, z = r["speed_ci"]
                    print(f"{b:>8} {t:6} {m:>8}  {r['ms']:7.3f}  {r['speed']:6.3f}x   {a:.3f} to {z:.3f}")
    print("\nSelected width × slots at head updates", d["frozen"]["steps"])
    for entry in d["seeds"]:
        for b, path in entry["selection"].items():
            print(entry["seed"], b, ["AR" if not k else f"{w}x{k}" for w, k in path])
    print("\nSampling / committed characters per call")
    for t, trial in d["sampling"].items():
        print("T =", t, " ".join(f"{k} {v['chars_per_call']:.3f}" for k, v in trial["methods"].items()))
    if "stream" in d:
        stream = d["stream"]
        print("\nPyTorch / cumulative seconds per stream")
        print("requests       AR     generation      updates    calibration     AR / all")
        for r in stream["cumulative"]:
            print(f"{r['end']:8}  {r['ar']:7.3f}   {r['generate']:12.3f}   {r['update']:10.3f}"
                  f"   {r['calibration']:12.3f}   {r['charged']:9.3f}x")
        print("Active shapes after", stream["steps"], "requests")
        for seed, path in zip(cfg["seeds"], stream["path"]):
            print(seed, ["AR" if not k else f"{w}x{k}" for w, k in path])
        v = stream["test"]["methods"]["selected"]
        print(f"After freezing on fresh prompts: {v['speed']:.3f}x decode, {v['speed_total']:.3f}x with prefill")
    if "payback" in d:
        print("\nAdditional requests / payback in groups of eight")
        for r in [d["payback"]["average"], *d["payback"]["by_seed"]]:
            print(r["seed"] or "Combined", "| first",r["first"],"| sustained",r["sustained"],
                  f"| net saving {r['final_saved']:.3f} s | ratio {r['speed']:.3f}x")


def example(d, i, step, source):
    if not 1 <= i <= len(d["examples"]):
        raise SystemExit(f"Choose an example between 1 and {len(d['examples'])}")
    x = d["examples"][i - 1]
    trace = x["traces"][str(step)][source]
    answer = trace.get("actual", x["answer"])
    print("Seed", x["seed"], "| prompt index", x["row"], "| offset", x["offset"])
    print("Full answer", repr(answer), "| prefill", repr(answer[0]))
    print("call   proposal    accepted   next   published prefix")
    pos = 1
    for call, (length, draft) in enumerate(zip(trace["len"], trace["draft"], strict=True), 1):
        end = pos + length
        accepted, extra = answer[pos:end - 1], answer[end - 1]
        assert draft.startswith(accepted)
        assert len(draft) == len(accepted) or draft[len(accepted)] != extra
        print(f"{call:4}   {draft!r:10}  {accepted!r:9}  {extra!r:5}  {answer[:end]!r}")
        pos = end
    assert pos == len(answer) == d["setup"]["output"]
    print(f"{pos - 1} post-prefill characters / {call} calls, equals AR = {x['answer'] == answer}")


def compare(x, y, path="root"):
    if isinstance(x, dict):
        assert sorted(x) == sorted(y), path
        for key in x:
            compare(x[key], y[key], f"{path}.{key}")
    elif isinstance(x, list):
        assert len(x) == len(y), path
        for j, (a, b) in enumerate(zip(x, y)):
            compare(a, b, f"{path}[{j}]")
    elif isinstance(x, float):
        assert math.isclose(x, y, rel_tol=1e-9, abs_tol=1e-9), (path, x, y)
    else:
        assert x == y, (path, x, y)


def audit():
    from verify import check
    from summary import build
    d = load_data()
    check(d)
    compare(d, build(d["setup"]["seeds"], include_stream="stream" in d, include_payback="payback" in d))
    print("All summary fields, paired intervals and example traces reconstructed.")


def retrain(out, seeds):
    out = out.expanduser().resolve()
    if out.exists() or ROOT in out.parents:
        raise SystemExit("Choose a fresh directory outside the archive. Existing files will be preserved.")
    if len(set(seeds)) != len(seeds):
        raise SystemExit("Use distinct seeds")
    out.mkdir(parents=True)
    for folder in ["study", "tests", "protocol"]:
        shutil.copytree(ROOT / folder, out / folder, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    for file in ["run.py", "requirements.txt"]:
        shutil.copyfile(ROOT / file, out / file)
    if (ROOT / "data" / "input.txt").exists():
        (out / "data").mkdir()
        shutil.copyfile(ROOT / "data" / "input.txt", out / "data" / "input.txt")

    def run(script, *extra):
        args = [sys.executable, "-u", f"study/{script}.py", "--seeds", *map(str, seeds), *extra]
        print(" ".join(args), flush=True)
        subprocess.run(args, cwd=out, check=True)

    run("train")
    run("frozen")
    run("select_shape")
    run("measure", "--what", "fidelity")
    run("sampling")
    run("measure", "--what", "native", "eager")
    run("stream")
    run("payback")
    run("exception")
    run("summary", "--out", "results.json")
    subprocess.run([sys.executable, "run.py", "--audit"], cwd=out, check=True)
    print("Fresh results in", out)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = p.add_mutually_exclusive_group()
    group.add_argument("--example", type=int, help="show a 1-based example from the plot")
    group.add_argument("--audit", action="store_true", help="verify raw data and reconstruct the figures' values")
    group.add_argument("--replay", action="store_true", help="regenerate the final greedy paths for every saved model")
    group.add_argument("--extended", action="store_true", help="also replay sampling and the final online heads using PyTorch")
    group.add_argument("--retrain", type=Path, metavar="DIR", help="train and time fresh models outside this folder")
    p.add_argument("--step", type=int, choices=[0, 64, 256, 1024, 2048], default=2048)
    p.add_argument("--source", choices=["text", "self"], default="self")
    p.add_argument("--seeds", type=int, nargs="+", default=[17, 29, 43, 61], help="seeds for --retrain")
    args = p.parse_args()
    if not __debug__:
        p.error("Use Python without -O to retain the experiment checks")
    if args.audit or args.replay or args.retrain or args.extended:
        if not (ROOT / "study" / "verify.py").exists():
            p.error("Extract the reproduction archive first. These actions require the study directory.")
    if args.audit:
        audit()
    elif args.replay or args.extended:
        from verify import replay
        replay(args.extended)
    elif args.retrain:
        retrain(args.retrain, args.seeds)
    elif args.example is not None:
        example(load_data(), args.example, args.step, args.source)
    else:
        overview(load_data())


if __name__ == "__main__":
    main()
