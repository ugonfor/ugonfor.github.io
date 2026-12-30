"""Inspect fixed inputs and score frozen replies. No network client or model call by default."""
from __future__ import annotations
import argparse
from copy import deepcopy
from datetime import datetime, timezone
import json
from math import isfinite
from pathlib import Path
import sys
from time import monotonic
from analysis import batch_summary, design_power
from arena import Episode, MAX_TURNS, OUTPUT_CAP, replay
from mazes import ARMS, KINDS, VERSION, fixture, jobs

PHASES=("pilot","calibration","main")
def dump(obj):
    return json.dumps(obj,ensure_ascii=False,sort_keys=True,allow_nan=False)

def schedule(phase):
    for job in jobs(phase):
        case=fixture(phase,job)
        env=Episode(case)
        yield {**case,"fingerprint":env.trace_id,"messages":env.history}

def run_one(case, config, generate):
    """generate(history, seed, max_new_tokens) -> (text, input_tokens, output_tokens).
    Keep config constant for a full phase. The callable never sees private scoring state.
    All inference is supplied by the caller. Never execute returned text as code.
    """
    if not isinstance(config,dict) or not all(isinstance(config.get(k),str) and config[k].strip()
            for k in ("model","revision","adapter","decoding","environment","seed_policy")):
        raise ValueError("Record model, revision, adapter, decoding, environment, seed_policy")
    env=Episode(case)
    start=datetime.now(timezone.utc).isoformat()
    t0=monotonic()
    usage=[]
    while not env.done:
        raw,inp,out=generate(deepcopy(env.history),case["seed"]+len(usage),OUTPUT_CAP)
        if type(inp)!=int or type(out)!=int or inp<0 or not 0<=out<=OUTPUT_CAP:
            raise ValueError("Missing usage or output outside the budget")
        env.step(raw)
        usage.append({"input":inp,"output":out})
    return {"version":VERSION,"id":case["id"],"phase":case["phase"],"config":config,
            "fingerprint":env.trace_id,"started":start,"seconds":monotonic()-t0,
            "raw":[v["raw"] for v in env.events],"usage":usage,"events":env.events}

def validate(phase, records):
    """Reconstruct every turn from raw replies. Abort on a missing, repeated or altered row."""
    cases=[fixture(phase,job) for job in jobs(phase)]
    if len(records)!=len(cases):
        raise ValueError(f"Expected {len(cases)} rows, got {len(records)}")
    scores=[]
    settings=records[0]["config"]
    if not all(isinstance(settings.get(k),str) and settings[k].strip()
               for k in ("model","revision","adapter","decoding","environment","seed_policy")):
        raise ValueError("Incomplete configuration")
    for case,row in zip(cases,records):
        if (row["version"],row["id"],row["phase"],row["config"])!=(VERSION,case["id"],phase,settings):
            raise ValueError("Bad input order, model, phase or version")
        if datetime.fromisoformat(row["started"]).tzinfo is None or not isfinite(row["seconds"]) or row["seconds"]<0:
            raise ValueError("Bad clock")
        score,events=replay(case,row["raw"])
        if row["fingerprint"]!=score["fingerprint"] or events!=row["events"] or len(row["usage"])!=len(events):
            raise ValueError("Transcript mismatch")
        for usage in row["usage"]:
            if type(usage["input"])!=int or type(usage["output"])!=int or usage["input"]<0 or not 0<=usage["output"]<=OUTPUT_CAP:
                raise ValueError("Token count invalid")
        scores.append(score)
    return scores

def summarize(phase,records):
    scores=validate(phase,records)
    info=batch_summary(scores,phase)
    info["config"]=records[0]["config"]
    info["resource_use"]={"seconds_sum":sum(r["seconds"] for r in records),
                          "input_tokens":sum(u["input"] for r in records for u in r["usage"]),
                          "output_tokens":sum(u["output"] for r in records for u in r["usage"]),
                          "calls":sum(len(r["usage"]) for r in records)}
    return info,scores

def plot_points(rows,arm):
    subset=[r for r in rows if r["arm"]==arm and r["kind"]=="detour"]
    if not subset:
        raise ValueError("No observations")
    return [[i,100*sum(bool(r["first_change"]) and r["first_change"]<=i for r in subset)/len(subset)] for i in range(1,MAX_TURNS+1)]

def rows_from(path):
    return [json.loads(x) for x in Path(path).read_text(encoding="utf-8").splitlines() if x.strip()]

def main():
    if len(sys.argv)==1:
        print("Design only. Use python3 run.py --help. Import verified model runs with measured inference times, never time this local replay as inference.",file=sys.stderr)
        return 2
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest="mode",required=True)
    show=sub.add_parser("show")
    show.add_argument("family",type=int,choices=range(1,13))
    show.add_argument("kind",choices=KINDS)
    show.add_argument("arm",choices=ARMS)
    for name in ("schedule","score"):
        m=sub.add_parser(name)
        m.add_argument("phase",choices=PHASES)
        if name=="score":
            m.add_argument("path")
            m.add_argument("--details",help="New JSONL file for replayed per-session outcomes")
    sub.add_parser("power")
    args=p.parse_args()
    if args.mode=="power":
        for n in (12,200):
            print(dump(dict(pairs=n, p_only_sleep=.15, p_only_base=.05,exact_power=design_power(n),
                            no_change_events_one_sided_95_upper=1-.05**(1/n))))
    if args.mode=="show":
        ep=Episode(fixture("pilot",(args.family,args.kind,args.arm)))
        for msg in ep.history:
            print(f"[{msg['role']}]\n{msg['content']}\n")
    if args.mode=="schedule":
        for row in schedule(args.phase):
            print(dump(row))
    if args.mode=="score":
        records=rows_from(args.path)
        info,rows=summarize(args.phase,records)
        if args.phase=="main":
            info["curves"]={arm:plot_points(rows,arm) for arm in ARMS}
        if args.details:
            with open(args.details,"x",encoding="utf-8") as stream:
                for row in rows:
                    print(dump(row),file=stream)
        print(json.dumps(info,indent=2,ensure_ascii=False,allow_nan=False))

if __name__=="__main__":
    raise SystemExit(main())
