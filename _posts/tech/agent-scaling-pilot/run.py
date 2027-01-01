"""Offline statistics for a synthetic model and an incomplete arithmetic pilot."""
import hashlib
import itertools
import json
import math
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SHA = "436d6c9a1841a36e553282702e7390ae08d491332224b0b6496db94a34a1832c"
PARAMS = {"synthetic_cases": 72, "puzzles": 9, "responses": 108, "aggregate_sha256": SHA}


def require(test, label):
    if not test:
        raise ValueError(label)


def scores(n, effort, false_rate, mixture):
    """Compute coverage and the probability that the returned answer is correct."""
    difficulty = [0.04, 0.60] if mixture == "heterogeneous" else [0.32, 0.32]
    coverage = selected = 0.0
    for base in difficulty:
        probability = 1 - (1 - base) ** ((effort / 64) ** 0.65)
        true = probability * 0.85
        accepted = true + (1 - probability) * false_rate
        coverage += (1 - (1 - probability) ** n) / 2
        selected += ((1 - (1 - accepted) ** n) * true / accepted if accepted else 0) / 2
    return coverage, selected


def simulation(rows):
    keys = itertools.product(["fixed_total", "fixed_per_candidate"],
                             ["homogeneous", "heterogeneous"], [0.0, 0.02, 0.15],
                             [1, 2, 4, 8, 16, 32])
    checked = {}
    for entry, (mode, mix, false_rate, n) in zip(rows, keys, strict=True):
        key = mode, mix, false_rate, n
        require(tuple(entry[k] for k in ("regime", "mixture", "fpr", "n")) == key, "grid")
        effort = 66 / n - 2 if mode == "fixed_total" else 64
        require(entry["effort_per_candidate"] == effort and entry["spend"] == n * (2+effort), "units")
        oracle, selected = scores(n, effort, false_rate, mix)
        require(0 <= selected <= oracle <= 1, "probability range")
        require(max(abs(oracle-entry["oracle"]), abs(selected-entry["selected"])) < 1e-12, "synthetic row")
        checked[key] = (oracle, selected)
    require(len(checked) == 72, "scenario count")
    def curve(mode, rate, component):
        return [[i, 100*checked[mode, "heterogeneous", rate, 2**i][component]] for i in range(6)]
    first = {"covered": curve("fixed_total", .15, 0), "selected": curve("fixed_total", .15, 1),
             "cleaner": curve("fixed_total", .02, 1)}
    second = {"covered_unit": curve("fixed_per_candidate", .15, 0),
              "returned_unit": curve("fixed_per_candidate", .15, 1),
              "returned_total": curve("fixed_total", .15, 1)}
    return first, second


def recount(d):
    require(d["completed"] == 9 and d["planned"] == 24, "development sample")
    cells = {(r["cap"], r["position"]): r for r in d["by_position"]}
    caps = [48, 96, 192]
    require(len(cells) == len(d["by_position"]) == 12, "cap and position")
    def add(cap, n, field):
        return sum(cells[cap, rank][field] for rank in range(1, n+1))
    for cap, j in itertools.product(caps, range(1,5)):
        r = cells[cap, j]
        require(r["samples"] == 9 and r["correct"] == 0, "puzzle count")
        require(0 <= r["parsed"] == r["outside_list"] <= 9-r["length"], "stage counts")
        require(0 < r["output_tokens"] <= cap*9 and r["input_tokens"] > 0, "token count")
    by_cap = {field: [[c, add(c, 4, field)] for c in caps]
              for field in ("length", "parsed", "correct")}
    totals = {field: sum(r[field] for r in cells.values())
              for field in ("samples", "length", "parsed", "correct", "outside_list", "input_tokens", "output_tokens")}
    comparison = []
    for n, cap in [(1,192), (2,96), (4,48), (2,192), (4,192)]:
        # No valid answer occurred at any position. Any subset has zero correct candidates.
        x, y = (add(cap, n, field) for field in ("input_tokens", "output_tokens"))
        comparison.append(dict(n=n, cap=cap, tasks=9, vote=0, oracle=0, parsed=add(cap, n, "parsed"),
                               input_tokens=x, output_tokens=y, total_tokens=x+y))
    require(d["settings"] == comparison, "overlapping settings")
    cost = {k: [[r["n"], r[k]] for r in comparison[:3]]
            for k in ("input_tokens", "output_tokens", "total_tokens")}
    # Each point follows the same nine tasks under two budgeting rules.
    frames = []
    for index, row in enumerate(comparison[:3]):
        other = comparison[0 if index == 0 else index+2]
        require(other["n"] == row["n"] and row["cap"]*row["n"] == 192, "matched budget")
        frames.append([[row[k], other[k]] for k in ("input_tokens", "total_tokens")])
    return by_cap, cost, frames, totals


def replay():
    payload = (HERE / "figures.json").read_bytes()
    require(hashlib.sha256(payload).hexdigest() == SHA, "input hash")
    data = json.loads(payload)
    first, second = simulation(data["synthetic"])
    third, fourth, frames, totals = recount(data["pilot"])
    result = {"points": {"1": first, "2": second, "3": third, "4": fourth},
              "frames": {"4": {"total_tokens": frames}}}
    return result, totals


if __name__ == "__main__":
    answer, summary = replay()
    if sys.argv[1:] == ["--check"]:
        records = json.loads((HERE / "results.json").read_bytes())["records"]
        require(len(records) == 1 and records[0]["params"] == PARAMS, "record")
        require(all(records[0][k] == v for k, v in answer.items()), "figure mismatch")
        print(json.dumps(summary, indent=2))
        print("Verified 72 synthetic cases, 12 grouped counts, 5 overlapping settings and 4 charts.")
    else:
        require(len(sys.argv) == 1, "use --check for the archive replay")
        job = json.load(sys.stdin)
        require(job["id"] == "recount" and job["params"] == PARAMS, "plan")
        print(json.dumps(answer, allow_nan=False))
