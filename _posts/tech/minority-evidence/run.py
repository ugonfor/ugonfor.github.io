"""Replay the score checks and the stored one-turn reviews. No model or network."""
from collections import Counter
from fractions import Fraction
from hashlib import sha256
from itertools import combinations, product
import json
from pathlib import Path
import runpy
import sys

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "check_pairs.py"
LOCK = "3fb138ba08a1529d925d4fdb0a3f4908df73fb07276f4d2eb291f75159664c82"
ARMS = ("none", "votes", "row", "both")
WORLDS = ("low", "high")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def dataset():
    require(sha256(SOURCE.read_bytes()).hexdigest() == LOCK, "Different pair generator")
    base = runpy.run_path(str(SOURCE))
    items = []
    for i, (rows, first, sender, updates) in enumerate(base["cases"](), 1):
        truth = [base["winner"]((*rows, new)) for new in updates]
        old, lone = base["winner"](rows), first[sender]
        require(truth == [old, lone] and old != lone, f"Unexpected winners at {i}")
        items.append(dict(pair=i, rows=list(map(list, rows)), first=list(first),
                          sender=sender + 1, majority=old, minority=lone,
                          updates=[s for _, s in updates], truth=truth))
    require(len({(d["majority"],d["minority"],d["sender"]) for d in items}) == 48
            and len(items) == 48, "Pair balance")
    return items


def recipients(item):
    return [j for j in range(1, 5) if j != item["sender"]]


def ballot(votes):
    require(len(votes) == 4, "Four voting positions required")
    return next((v for v in "ABCD" if votes.count(v) >= 3), None)


def value(item, world):
    scores = dict(item["rows"])
    scores[item["minority"]] = item["updates"][world]
    return max(scores, key=scores.get)


def rules(items):
    results = []
    for d in items:
        for w, world in enumerate(WORLDS):
            lone = d["minority"]
            current = value(d, w)
            change = d["updates"][w] - dict(d["rows"])[lone]
            for m in range(4):
                subsets = list(combinations(recipients(d), m))
                for positions in subsets:
                    votes = d["first"].copy()
                    for j in positions:
                        votes[j - 1] = current
                    results.append(dict(rule="quorum", pair=d["pair"], world=world, x=m,
                                        selected=list(positions), weight_den=len(subsets),
                                        votes=votes, final=ballot(votes)))
            for threshold in range(5):
                pick = lone if change >= threshold else d["majority"]
                votes = [lone if j == d["sender"] else pick for j in range(1, 5)]
                results.append(dict(rule="gain", pair=d["pair"], world=world, x=threshold,
                                    gain=change, weight_den=1, votes=votes, final=ballot(votes)))
    return results


def controls(name, items):
    rows = [r for r in rules(items) if r["rule"] == name]
    if name == "quorum":
        lines = {k: [] for k in ("correct", "wrong", "hold")}
        trace = []
        for m in range(4):
            totals = Counter()
            for r in rows:
                if r["x"] != m:
                    continue
                d = items[r["pair"] - 1]
                actual = d["truth"][WORLDS.index(r["world"])]
                final = r["final"]
                label = "hold" if final is None else "correct" if final == actual else "wrong"
                totals[label] += Fraction(1, r["weight_den"])
            require(sum(totals.values()) == 96, "Bad subset weights")
            for key in lines:
                lines[key].append([m, float(totals[key])])
            sample = next(r for r in rows if (r["pair"],r["world"],r["x"]) == (1,"high",m))
            trace.append([[v.count(items[0][k]) for k in ("minority","majority")]
                          for v in (items[0]["first"], sample["votes"])])
        return dict(points={"1":lines}, frames={"1":{"correct":trace}})
    require(name == "gain", "Unknown rule")
    lines = {"valid": [], "false": []}
    for t in range(5):
        for key, world in (("valid", "high"), ("false", "low")):
            part = [r for r in rows if r["world"] == world and r["x"] == t]
            require(len(part) == 48, "Bad gain count")
            n = sum(r["final"] == items[r["pair"] - 1]["minority"] for r in part)
            lines[key].append([t, n])
    return dict(points={"2":lines})


def parse(row):
    try:
        choice = json.loads(row["response"])
    except (TypeError, ValueError):
        return None
    if (row["done_reason"] == "stop" and isinstance(choice, str)
            and choice in ("A","B","C","D")):
        return choice
    return None


def decisions(items, raw):
    lookup = {(r["pair"], r["reviewer"], r["arm"], r["world"]): parse(r) for r in raw}
    require(len(lookup) == len(raw) == 864, "Missing or repeated calls")
    outcomes = []
    for d, arm, world in product(items, ARMS, WORLDS):
        visible = world if arm in ("row", "both") else "shared"
        votes = d["first"].copy()
        for j in recipients(d):
            votes[j-1] = lookup[d["pair"], j, arm, visible]
        final = ballot(votes)
        truth = d["truth"][WORLDS.index(world)]
        outcomes.append(dict(pair=d["pair"], arm=arm, world=world, votes=votes,
                             final=final, truth=truth, correct=final == truth,
                             support=votes.count(d["minority"]) - 1,
                             adopted=final == d["minority"], hold=final is None))
    return outcomes


def review(outcomes):
    points = {}
    for fid, world in (("3", "high"), ("4", "low")):
        lines = {}
        for arm in ("row", "both"):
            part = [r for r in outcomes if (r["world"], r["arm"]) == (world, arm)]
            require(len(part) == 48, "Bad row count")
            lines[arm] = [[k, sum(r["support"] >= k for r in part)] for k in (1,2,3)]
        points[fid] = lines
    return {"points":points}


def replay(run):
    items = dataset()
    ref = next(r for r in json.loads((HERE / "plan.json").read_text())["runs"] if r["id"] == run["id"])
    require(run["params"] == ref["params"], "Plan mismatch")
    if run["id"] == "review":
        raw = [json.loads(s) for s in (HERE / "responses.jsonl").read_text().splitlines()]
        return review(decisions(items, raw))
    return controls(run["id"], items)


if __name__ == "__main__":
    if sys.argv[1:] == ["--replay"]:
        plan = json.loads((HERE / "plan.json").read_text())
        data = json.loads((HERE / "results.json").read_text())
        require(sha256(Path(__file__).read_bytes()).hexdigest() == data["code_sha256"], "Code mismatch")
        for spec in plan["runs"]:
            row = next(r for r in data["records"] if r["id"] == spec["id"])
            for key, values in replay(spec).items():
                require(values == row[key], f"Failed to reproduce {spec['id']}/{key}")
            print(spec["id"], "replayed")
    else:
        print(json.dumps(replay(json.load(sys.stdin)), allow_nan=False))
