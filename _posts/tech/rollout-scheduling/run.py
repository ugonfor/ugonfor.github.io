"""Rollout scheduling notebook. Python 3.12, standard library.
Run python3 run.py > replay.json. Timing and start dates will vary.
The code computes the combinatorics and the CSC masks. It does NOT train
the language model in Zhang (2026), whose reported numbers are inputs.
"""
from collections import Counter
from datetime import datetime, timezone, timedelta
from hashlib import sha256
from itertools import combinations, permutations
from math import comb, exp
from pathlib import Path
from platform import python_version
import json
import time


def measure(figures, name, name_ko, f):
    start = datetime.now(timezone.utc)
    clock = time.perf_counter()
    value = f()
    elapsed = time.perf_counter() - clock
    return dict(figures=figures, name=name, name_ko=name_ko,
                start=start.isoformat(timespec="seconds").replace("+00:00", "Z"),
                date=start.astimezone(timezone(timedelta(hours=9))).isoformat()[:10],
                seconds=round(elapsed, 7), **value)


def assignment():
    # Positions represent the exact multiset of version lags 0..7.
    # There are four long and four short groups. No response is split.
    allocations = []
    for long_lags in combinations(range(8), 4):
        labels = "".join("L" if i in long_lags else "S" for i in range(8))
        allocations.append(labels)
    hist = []
    for limit in range(8):
        n = limit + 1
        c = Counter(s[:n].count("L") for s in allocations)
        counts = [c[k] for k in range(5)]
        assert counts == [comb(n,k) * comb(8-n,4-k) for k in range(5)]
        assert sum(counts) == len(allocations) == 70
        hist.append(dict(limit=limit, accepted=n, counts=counts))
    # Independent cross-check with individually numbered jobs.
    full = Counter("".join("L" if j >= 4 else "S" for j in jobs)
                   for jobs in permutations(range(8)))
    assert set(full) == set(allocations) and set(full.values()) == {24*24}
    assert hist[3]["counts"] == [1,16,36,16,1]
    examples = ["SSSSLLLL", "SLSLSLSL", "LLLLSSSS"]
    assert all(x in allocations for x in examples)
    return dict(labels=allocations, examples=examples, hist=hist)


def csc():
    # Published summary data. The denominators and intervals are those of
    # Table 1 in arXiv:2612.00091v1. No CI for differences is inferred.
    # id, eta_base, lambda, fixed cap, kept %, MBPP pass@1 %, 95% CI radius
    table = [
        ("csc", 8, .5, None, 20, 53.4, 1.5),
        ("double", 16, .5, None, 42, 55.8, 2.2),
        ("gentle", 12, .25, None, 64, 57.5, 2.8),
        ("cap2", None, None, 2, 5, 54.5, 1.7),
        ("cap4", None, None, 4, 56, 57.4, 1.8),
        ("all", None, None, None, 100, 59.7, 1.7),
    ]
    rules = []
    for key, base, decay, cap, kept, score, half in table:
        # Eq. for the isolated gate as used in the follow-up, not the
        # execution-time-adjusted threshold of the entire ICML system.
        limits = [base*exp(-decay*d) if base else cap for d in range(1,6)]
        masks = [[int(t is None or lag <= t) for lag in range(9)] for t in limits]
        rules.append(dict(id=key, base=base, decay=decay, fixed=cap, limits=limits,
                          masks=masks, reported=dict(kept=kept, pass1=score, ci95=half)))
    assert list(map(sum,rules[0]["masks"])) == [5,3,2,2,1]
    assert all(all(row) for row in rules[-1]["masks"])
    return dict(source="https://arxiv.org/html/2612.00091v1#S4.SS4", table=1,
                generated_percent=[10,30,50,70,100], rules=rules)


def main():
    records = [
        measure([1], "Enumerate lag assignments", "시차 배치 전수 계산", assignment),
        measure([2], "Recalculate six filters", "채택 규칙 6개 재계산", csc),
    ]
    print(json.dumps(dict(code_sha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                          python=python_version(), records=records),
                     ensure_ascii=False, allow_nan=False, separators=(",",":")))


if __name__ == "__main__":
    main()
