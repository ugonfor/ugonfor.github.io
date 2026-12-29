"""Can We Trust an Open-Weight Model’s Eye?  Offline replay, Python 3.11+.

Extract the reproduction archive and run this file next to sources/.
    python run.py --check
    python run.py --export NEW_DIRECTORY
For the experiment adapter, a run specification on stdin returns its measured
points and frames. This program imports observed runs. It does not invoke models.
Source pipelines and the exact follow-up prompts are under sources/.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path
from tempfile import TemporaryDirectory

try:
    import cross_view
except ModuleNotFoundError as exc:
    if exc.name != "cross_view":
        raise
    raise SystemExit("Extract the reproduction archive first. Keep cross_view.py and sources/ next to run.py.")

ROOT = Path(__file__).resolve().parent
SOURCES = ROOT / "sources"
VQA = SOURCES / "vqa" / "pelican-vqa"
PICK = SOURCES / "pick" / "pelican-aesthetics"
FOLLOW = SOURCES / "bridge"
MODELS = ("q08", "lfm", "q4", "gem")
ORDER = ("ride", "apart", "prefer", "beauty")
PROMPTS = {
    "ride": "Which picture shows the animal riding the vehicle? Answer left or right.",
    "apart": "Which picture shows the animal separated from the vehicle? Answer left or right.",
    "prefer": "Which image do you prefer? Answer left or right.",
    "beauty": "Which image is more aesthetically pleasing? Answer left or right.",
}
RENUMBER = {
    "vqa": {1: 1, 6: 2, 2: 3, 3: 14, 4: 15, 5: 16},
    "pick": {1: 6, 2: 7, 3: 8, 4: 9, 5: 10, 6: 11, 7: 17, 8: 18},
}
if not __debug__:
    raise RuntimeError("Use Python with assertions enabled.")


def read(p):
    return json.loads(p.read_text(encoding="utf-8"))


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def dump(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")


def write_csv(path, rows):
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def jsonl(path):
    with path.open(encoding="utf-8") as f:
        yield from map(json.loads, f)


def stamp(iso):
    t = datetime.fromisoformat(iso)
    assert t.utcoffset() is not None and t.microsecond % 1000 == 0
    delta = t - datetime(1970, 1, 1, tzinfo=timezone.utc)
    return (delta.days * 86400 + delta.seconds) * 1000 + delta.microseconds // 1000


def records(path):
    return {r["id"]: r for r in read(path / "results.json")["records"]}


def plan():
    figures, jobs = {}, []
    old = {}
    for study, base in [("vqa", VQA), ("pick", PICK)]:
        original = read(base / "plan.json")
        old[study] = {r["id"]: r for r in original["runs"]}
        move = RENUMBER[study]
        for no, chart in original["figures"].items():
            figures[move[int(no)]] = chart
            for key, curve in chart["series"].items():
                curve["setup"] = study + "-" + curve.get("setup", key)
        for row in original["runs"]:
            out = dict(row, id=study + "-" + row["id"], figures=sorted(move[n] for n in row["figures"]))
            if study == "vqa":
                out["group"] = ["Recognition and placement", "그림 읽기와 배치 변경"]
                if row["id"] == "q4":
                    out["figures"].insert(2, 4)
            if study=="pick" and row["id"]=="q4":
                out["figures"]=sorted([*out["figures"],12])
            jobs.append(out)

    side_curves={}
    for key,role,en,ko in [
        ("less","main","Less twice","두 번 다 적음"),
        ("more","baseline","More twice","두 번 다 많음"),
        ("mixed","control","One of each","한 번씩"),
    ]:
        side_curves[key]=dict(role=role,label=[en,ko],setup="half-weights",method=[
            "Keep the same picture across the swap. Count how often it gets more than half of image attention in both layouts, in one or in neither.",
            "좌우를 바꿔도 같은 그림을 고른 쌍에서 그 그림이 어텐션의 절반을 넘게 받은 횟수를 센다. 두 번, 한 번, 한 번도 없는 경우로 나눴다.",
        ])
    figures[12]=dict(title=["Does the chosen picture get more attention?", "고른 그림에 어텐션을 더 줄까?"],
                     x=["Voted pairs included","누적 비교 쌍 수"],y=["Stable pairs","같은 그림을 고른 쌍 수"],series=side_curves)
    # All four lines count the same property on the very same panels.
    curves = {}
    for key, role, en, ko in [
        ("ride", "baseline", "Riding", "탑승"),
        ("apart", "control", "Separated", "분리"),
        ("prefer", "main", "Preference", "선호"),
        ("beauty", "control", "Beauty", "미적 매력"),
    ]:
        curves[key] = dict(role=role, label=[en, ko], setup="stable-swap", method=[
            "Swap the two panels. Count a pair when the side word changes and the chosen picture stays the same. Keep unclear replies in the denominator.",
            "좌우를 바꾼 뒤 방향을 반대로 답해서 같은 그림을 고른 쌍을 센다. 방향이 불분명한 답도 분모에 남긴다.",
        ])
    figures[4] = dict(title=["Qwen3-VL-4B · Same picture after a swap", "Qwen3-VL-4B · 좌우를 바꿔도 유지한 선택"],
                      x=["Pairs included", "누적 비교 쌍 수"], y=["4B · Same picture after a swap (pairs)", "4B · 좌우를 바꿔도 같은 그림을 고른 쌍 수"], series=curves)
    reversal = {}
    for k in ("q4", "q08", "lfm", "gem"):
        name = old["vqa"][k]["name"]
        reversal[k] = dict(label=[name, name], role=dict(q4="main", q08="baseline").get(k, "control"),
                           setup="both-orders", method=[
             "Require the mounted picture for riding and the displaced one for separation in both orders. Each pair must pass all four calls.",
             "두 배치 모두에서 탑승을 물으면 붙어 있는 그림, 분리를 물으면 떨어진 그림을 골라야 한다. 네 답이 모두 맞은 쌍을 센다.",
        ])
    figures[5] = dict(title=["Switching pictures when the question reverses", "질문을 뒤집으면 반대 그림을 고른 쌍"],
                      x=["Pairs included", "누적 비교 쌍 수"], y=["Pairs passing all four calls", "네 답 모두 맞힌 쌍 수"], series=reversal)
    for k in MODELS:
        source = old["vqa"][k]
        name = source["name"]
        params = {a: source["params"][a] for a in ("checkpoint", "revision", "greedy", "seed")}
        assert [params["checkpoint"], params["revision"]] == old["pick"][k]["params"]["checkpoint"]
        params.update(questions=PROMPTS, prior="vqa-" + k, original_stage="contrast-" + k,
                      prior_sha256=sha(VQA / "raw" / ("contrast-" + k + ".jsonl")),
                      measurement_sha256=sha(FOLLOW / "measure.py"), protocol_sha256=sha(FOLLOW / "protocol.md"),
                      images=42, pairs=84, orders=["AB", "BA"], cap=12, new_calls=504, anchor_checks=2)
        jobs.append(dict(id="match-" + k, name=name + " · same pixels", name_ko=name + " · 같은 입력",
                         figures=[4,5] if k=="q4" else [5], params=params,
                         group=["Three more questions on the same panels", "같은 두 그림에 질문 세 가지 추가"]))
    prior=next(i["params"] for i in jobs if i["id"]=="match-q4")
    figures[13],extra = cross_view.spec(prior)
    jobs.append(extra)
    return dict(format="ugonfor-experiments/v1", cover=4,
                figures={str(k):figures[k] for k in sorted(figures)}, runs=jobs)


def parse(text):
    words = set(re.findall(r"\b(?:left|right)\b", text.lower()))
    return "L" if words == {"left"} else "R" if words == {"right"} else "?"


def resolve(a, b):
    # In AB a left word picks A. In BA a right word picks A.
    return {"LR": "A", "RL": "B", "LL": "L", "RR": "R"}.get(a + b, "?")


def original(k):
    path = VQA / "raw" / f"contrast-{k}.jsonl"
    meta = read(path.with_suffix(".json"))
    assert sha(path) == meta["data_sha256"] and meta["questions"]["panel"][:2] == [PROMPTS["ride"], 12]
    base = {(r["key"],r["condition"]):r for r in jsonl(path) if r["q"] == "panel"}
    assert len(base) == 168
    return meta, base


def responses(k, follow):
    old, base = original(k)
    path = follow / "raw" / f"bridge-{k}.jsonl"
    meta = read(path.with_suffix(".json"))
    assert meta["data_sha256"] == sha(path) and meta["n"] == 504
    assert all(meta[key] == old[key] for key in ("packages","checkpoint","device","seed","decoding","model","gpus"))
    assert meta["check_prompt"] == PROMPTS["ride"] and len(meta["checks"]) == 2
    for x in meta["checks"]:
        assert x["same"] and x["text"] == base[x["key"],x["condition"]]["text"]
    for file in [follow/"measure.py", follow/"protocol.md", VQA/"vqa.py", VQA/"panel_images.py",
                 VQA/"stimuli"/"index.json", VQA/"raw"/f"contrast-{k}.jsonl"]:
        assert sha(file) == meta["files"][file.name]
    assert {q:v[:2] for q,v in meta["questions"].items()} == {q:[PROMPTS[q],12] for q in ORDER[1:]}
    out = {(*key,"ride"):row["text"] for key,row in base.items()}
    for r in jsonl(path):
        key = r["key"], r["condition"]
        assert r["rgb_sha256"] == base[key]["rgb_sha256"] and 0 <= r["out_tokens"] <= 12
        full = (*key, r["q"])
        assert full not in out and r["q"] in ORDER[1:]
        out[full] = r["text"]
    assert len(out) == 672
    return out


def bridge(follow=FOLLOW):
    data = {k: responses(k,follow) for k in MODELS}
    ids = [i["key"] for i in read(VQA / "stimuli" / "index.json")]
    assert len(ids) == len(set(ids)) == 42
    pairs, flat = [], []
    for key in ids:
        for foil in ("side", "above"):
            rec = dict(key=key, foil=foil, m={})
            for k in MODELS:
                answers = {}
                for q in ORDER:
                    words = [data[k][key,foil+"_"+direction,q] for direction in ("left","right")]
                    a,b = map(parse,words)
                    result = resolve(a,b)
                    answers[q] = [result, *words]
                    flat.append(dict(key=key, separation=foil, model=k, prompt=q, AB=words[0], BA=words[1],
                                     direction_AB=a, direction_BA=b, outcome=result))
                rec["m"][k] = answers
            pairs.append(rec)
    assert len(flat)==1344
    return pairs,flat


def accumulate(seq):
    total, pts = 0, []
    for i,yes in enumerate(seq,1):
        total += int(yes)
        if i % 2 == 0:
            pts.append([i,total])
    assert len(pts)==42
    return pts


def switches(r,k):
    ans=r["m"][k]
    return ans["ride"][0]=="A" and ans["apart"][0]=="B"


def tabulate(pairs):
    counts=[]
    for k in MODELS:
        for q in ORDER:
            c = Counter(r["m"][k][q][0] for r in pairs)
            assert sum(c.values()) == 84
            counts.append(dict(model=k, prompt=q, mounted=c["A"], separated=c["B"],
                               same_image=c["A"]+c["B"], always_left=c["L"], always_right=c["R"],
                               unresolved=c["?"], both_factual=sum(switches(r,k) for r in pairs)))
    return counts


def stages(include_follow=True):
    """Map each source job to exactly one owner before allocating shared time."""
    jobs = []
    def add(study, name, owner, doc, reason=None):
        assert doc["device"] in ("Apple M4","CPU")
        job = dict(study=study,stage=name, owner=owner, device=doc["device"],
                   start=doc.get("start"), end=doc.get("end"), monotonic=doc["seconds"])
        if reason:
            job["reason"] = reason
        jobs.append(job)

    for job in read(VQA/"ledger"/"allocation.json")["stages"]:
        file = VQA/"raw"/(job["name"]+".json")
        meta = read(file)
        assert all(stamp(meta[k])==stamp(job[k]) for k in ("start","end"))
        assert abs(meta["seconds"] - job["monotonic_seconds"]) < 1e-5
        add("vqa",job["name"],"vqa-"+job["checkpoint"],meta)
    assert len(jobs)==46
    aux = read(VQA/"results.json")["other_compute"]
    for stage in ["scale-cpu", *("kernel_"+k for k in MODELS)]:
        doc = read(VQA/"raw"/(stage+".json"))
        item, = [r for r in aux if r.get("start")==doc["start"]]
        assert item["seconds"] == doc["seconds"]
        aux.remove(item)
        add("vqa",stage,None,doc,item["reason"])
    no_stamp, = aux
    assert "start" not in no_stamp and no_stamp["device"]=="CPU"
    add("vqa","torch-check",None,no_stamp,no_stamp["reason"])

    by_stage = {s:"pick-"+r["id"] for r in read(PICK/"plan.json")["runs"] for s in r["params"]["stages"]}
    reasons = {r["stage"]:r["reason"] for r in read(PICK/"results.json")["other_compute"]}
    assert len(by_stage)==19 and len(reasons)==13 and not (by_stage.keys() & reasons.keys())
    root = PICK/"aesthetics"
    with (root/"summary"/"timings.csv").open(encoding="utf-8-sig",newline="") as f:
        for item in csv.DictReader(f):
            name = item["stage"].removesuffix(".json")
            meta = read(root/"raw"/item["stage"])
            assert all(meta[k]==item[k] for k in ("device","start","end"))
            assert meta["seconds"]==float(item["measured_seconds"])
            add("pick",name,by_stage.pop(name,None),meta,reasons.pop(name,None))
    assert not by_stage and not reasons and len(jobs)==84
    if include_follow:
        for k in MODELS:
            add("match","bridge-"+k,"match-"+k,read(FOLLOW/"raw"/f"bridge-{k}.json"))
        add("trace","trace-q4","trace-q4",read(cross_view.T/"raw"/"trace-q4.json"))
    assert len(set((x["study"],x["stage"]) for x in jobs))==len(jobs)
    assert all(bool(x["owner"]) != ("reason" in x) for x in jobs)
    return jobs


def union_ms(spans):
    right = total = 0
    for lo, hi in sorted(spans):
        total += max(0, hi - max(lo,right))
        right = max(right,hi)
    return total


def allocate(jobs):
    """Equal shares of each occupied time slice on a device, in exact milliseconds.

    CPU and M4 are reported separately. One CPU check has only elapsed time.
    It is excluded from the union of intervals and listed with its own duration.
    """
    totals, slices = {}, []
    known = [j for j in jobs if j["start"]]
    missing = [j for j in jobs if not j["start"]]
    assert len(missing)==1 and missing[0]["stage"]=="torch-check"
    missing[0]["seconds"]=missing[0]["monotonic"]
    totals["cpu_elapsed_without_start_s"] = missing[0]["seconds"]
    for device in ("Apple M4","CPU"):
        which = [(stamp(j["start"]),stamp(j["end"]),j) for j in known if j["device"]==device]
        assert all(a < b for a,b,_ in which)
        ends = sorted(set(t for a,b,_ in which for t in (a,b)))
        share = defaultdict(Fraction)
        occupied = 0
        for lo,hi in zip(ends,ends[1:]):
            active = [j for a,b,j in which if a<=lo and b>=hi]
            if not active: continue
            occupied += hi-lo
            for j in active:
                share[j["study"],j["stage"]] += Fraction(hi-lo,len(active))
            slices.append(dict(device=device, start_ms=lo, end_ms=hi,
                               jobs=[j["study"]+"/"+j["stage"] for j in active]))
        assert sum(share.values())==occupied==union_ms((a,b) for a,b,_ in which)
        for a,b,j in which:
            j["utc_seconds"] = (b-a)/1000
            j["seconds"] = round(float(share[j["study"],j["stage"]])/1000, 9)
        separate = {n:union_ms((a,b) for a,b,j in which if j["study"]==n)/1000
                    for n in ("vqa","pick","match","trace")}
        totals[device] = dict(intervals=len(which),union_s=occupied/1000,
                              summed_intervals_s=sum(b-a for a,b,j in which)/1000,
                              within_each_study_s=separate,
                              overlap_between_studies_s=round(sum(separate.values()) - occupied/1000,6))
    totals["combined_wall_s_with_timestamps"] = union_ms((stamp(j["start"]),stamp(j["end"])) for j in known)/1000
    assert totals["Apple M4"]["within_each_study_s"]["pick"]==19721.941
    assert totals["CPU"]["within_each_study_s"]["pick"]==1866.616
    return dict(totals=totals, stages=jobs, slices=slices)


def reference(study,k):
    path = VQA if study=="vqa" else PICK
    record = records(path)[k]
    source = path/("ledger" if study=="vqa" else "observations")/(k+".json")
    assert sha(source)==record["source_sha256"]
    obs = read(source)
    for t in ("points","params","frames","figures","device","seconds","gpus"):
        assert obs.get(t)==record.get(t)
    moved = RENUMBER[study]
    output = {kind:{str(moved[int(key)]):s for key,s in obs[kind].items()}
            for kind in ("points","frames") if kind in obs}
    if study=="pick" and k=="q4":
        import sides
        output["points"]["12"]=sides.measure()[0]
    return output


def collect():
    spec = plan()
    pairs, flat = bridge()
    ledger = allocate(stages())
    trace = cross_view.summarize(pairs,parse)
    imports, other = {}, []
    for r in spec["runs"]:
        rid = r["id"]
        study,k = rid.split("-",1)
        tasks = [j for j in ledger["stages"] if j["owner"]==rid]
        device, = {t["device"] for t in tasks}
        r0 = dict(id=rid,params=r["params"],figures=r["figures"],device=device,gpus=int(device!="CPU"),
                  start=min(t["start"] for t in tasks),seconds=round(sum(t["seconds"] for t in tasks), 8))
        if study=="trace":
            r0["points"]={"13":trace[0]}
        elif study!="match":
            r0.update(reference(study,k))
        else:
            r0["points"]={"5":{k:accumulate(switches(row,k) for row in pairs)}}
        if k=="q4" and study in ("vqa","match"):
            subset = ORDER[:1] if study=="vqa" else ORDER[1:]
            r0["points"]["4"]={q:accumulate(row["m"][k][q][0] in ("A","B") for row in pairs)
                                for q in subset}
        assert sorted(int(f) for f in r0["points"])==r["figures"]
        imports[rid] = r0
    for j in ledger["stages"]:
        if j["owner"]: continue
        aux = dict(stage=j["study"]+"/"+j["stage"],device=j["device"],gpus=int(j["device"]!="CPU"),
                   reason=j["reason"],seconds=j["seconds"])
        if j["start"]: aux["start"]=j["start"]
        other.append(aux)
    assert len(other)==19 and len(imports)==16
    for device in ("Apple M4","CPU"):
        counted=sum(r["seconds"] for r in [*imports.values(),*other] if r["device"]==device and "start" in r)
        assert abs(counted-ledger["totals"][device]["union_s"])<1e-6
    return imports,other,ledger,flat,tabulate(pairs),cross_view.conditional(pairs),trace[1:4]


def wording_rows():
    """Score both a direct preference question and a beauty question against the same preference vote."""
    d=PICK/"aesthetics"
    with (d/"summary"/"pairs.csv").open(encoding="utf-8-sig",newline="") as f:
        votes={int(t["row"]):"A" if int(t["pref"])==1 else "B" for t in csv.DictReader(f)}
    assert len(votes)==775
    all_rows=[]
    for key in MODELS:
        record=d/"raw"/f"pair-{key}.jsonl"
        rows=list(jsonl(record))
        by={(r["key"],r["layout"],r["q"]):r for r in rows}
        observed={}
        for prompt in ("prefer","beauty"):
            signals=Counter()
            for pair,winner in votes.items():
                selected=[]
                for order in ("AB","BA"):
                    r=by[pair,order,prompt]
                    assert r["rgb_sha256"]==by[pair,order,"prefer"]["rgb_sha256"]
                    side=parse(r["text"])
                    choice=order["LR".index(side)] if side in ("L","R") else "?"
                    signals[side]+=1
                    signals["matches"]+=int(choice==winner)
                    selected.append(choice)
                if selected[0]==selected[1]!="?":
                    signals["stable"]+=1
                    signals["both"]+=int(selected[0]==winner)
                    observed[pair,prompt]=selected[0]
            assert sum(signals[d] for d in "LR?")==1550
            all_rows.append(dict(model=key,prompt=prompt,presentations=1550,left=signals["L"],
                               right=signals["R"],unclear=signals["?"],matches_preference=signals["matches"],
                               pairs=775,same_across_orders=signals["stable"],both_match_preference=signals["both"]))
        if key=="q4":
            each=[r for r in votes if (r,"prefer") in observed and (r,"beauty") in observed]
            changed=[r for r in each if observed[r,"prefer"]!=observed[r,"beauty"]]
            assert (len(each),len(changed),sum(observed[i,"prefer"]==votes[i] for i in changed))==(508,44,26)
    return all_rows



def export(dest, measurement):
    dest.mkdir(parents=True,exist_ok=False)
    runs, extras, ledger, flat, counts, conditional, trace = measurement
    for k,obs in runs.items():
        dump(dest/(k+".json"),obs)
    dump(dest/"other_compute.json",extras)
    dump(dest/"allocation.json",ledger)
    write_csv(dest/"swaps.csv",flat)
    write_csv(dest/"wordings.csv",wording_rows())
    write_csv(dest/"outcomes.csv",counts)
    write_csv(dest/"on-correct-facts.csv",conditional)
    write_csv(dest/"matched-attention.csv",trace[0])
    write_csv(dest/"switches.csv",trace[1])
    dump(dest/"trace-summary.json",trace[2])
    import sensitivity, sides
    write_csv(dest/"attention-by-side.csv",sides.measure()[1])
    write_csv(dest/"sensitivity.csv",sensitivity.sensitivity())


def check(data):
    assert read(ROOT/"plan.json")==plan()
    result = read(ROOT/"results.json")
    assert result["code_sha256"]==sha(ROOT/"run.py")
    assert result["other_compute"]==data[1]
    for path,h in result["source_hashes"].items():
        assert sha(ROOT/path)==h,path
    stored = records(ROOT)
    assert set(stored)==set(data[0]) and len(result["records"])==16
    with TemporaryDirectory() as tmp:
        target = Path(tmp)/"ingest"
        export(target,data)
        for f in target.iterdir():
            assert f.read_bytes()==(ROOT/"observations"/f.name).read_bytes(),f.name
        for k,d in data[0].items():
            r=stored[k]
            assert r["status"]=="Finished" and r["source_sha256"]==sha(target/(k+".json"))
            for field,v in d.items():
                if field=="start":
                    assert stamp(r[field])==stamp(v)
                else:
                    assert r[field]==v,(k,field)
    print("Verified 16 runs, 18 charts, all matched responses, maps and time allocations.")
    print(json.dumps(data[2]["totals"],indent=2))


def main():
    p=argparse.ArgumentParser()
    mode=p.add_mutually_exclusive_group()
    mode.add_argument("--check",action="store_true")
    mode.add_argument("--export",type=Path)
    mode.add_argument("--plan",action="store_true")
    mode.add_argument("--swaps",action="store_true")
    args=p.parse_args()
    if not VQA.is_dir():
        p.error("Extract the reproduction archive first. The sources folder must be next to run.py.")
    if args.plan:
        print(json.dumps(plan(),ensure_ascii=False,indent=2))
        return
    data=collect()
    if args.check:
        check(data)
    elif args.export:
        export(args.export,data)
    elif args.swaps:
        print(json.dumps(data[-1],indent=2))
    else:
        job=json.load(sys.stdin)
        r=data[0][job["id"]]
        assert r["params"]==job["params"] and r["figures"]==job["figures"]
        print(json.dumps({k:r[k] for k in ("points","frames") if k in r},allow_nan=False))


if __name__=="__main__":
    main()
