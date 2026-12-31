"""Replay the aggregate maze checks with Python 3.10+ and no dependencies."""
import hashlib
import json
import sys
from collections import Counter
from fractions import Fraction
from pathlib import Path

HERE = Path(__file__).resolve().parent
INPUT = "510513ab4360ddc9ea1e330523265315259e2ec751f4613599e68a33897a7bf1"
PARAMS = {"boards": 72, "assignments": 2, "prior_boards": 24, "controls": 8, "aggregate_sha256": INPUT}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def total(hist):
    return sum(i * frequency for i, frequency in enumerate(hist))


def empirical_interval(rows, n, divisor):
    """Inverse-CDF quantiles of the bootstrap mean. No ordered boards needed."""
    sums = {0: 1}
    for _ in range(n):
        updated = Counter()
        for step, count in rows:
            for subtotal, multiplicity in sums.items():
                updated[subtotal + step] += multiplicity * count
        sums = updated
    mass = n ** n
    require(sum(sums.values()) == mass, "bootstrap mass")
    bounds = []
    cumulative = 0
    for score, frequency in sorted(sums.items()):
        cumulative += frequency
        while len(bounds) < 2 and 40 * cumulative >= (1, 39)[len(bounds)] * mass:
            bounds.append(Fraction(score, n * divisor))
    return bounds, Fraction(sum(v for k, v in sums.items() if k <= 0), mass)


def paired_checks(data, n, slots):
    primary, diagnostic = data["routes"], data["diagnostic"]
    def openings(cue, source=primary):
        return total(source[cue]["per_board"])
    brief = openings("brief")
    omit = openings("omitted")
    new = openings("brief", diagnostic)
    other = openings("omitted", diagnostic)
    controls = data["control_totals"]
    k = len(controls)
    require(k == PARAMS["controls"] and all(0 <= x <= n*slots for x in controls), "controls")
    expected = {
        "brief_omitted": (brief - omit, slots),
        "brief_matched": (brief - openings("matched"), slots),
        "diagnostic": (new - brief, slots),
        "diagnostic_omitted": (other - omit, slots),
        "interaction": ((new - brief) - (other - omit), slots),
        "pooled_controls": (k * new - sum(controls), slots * k),
        "controls_baseline": (sum(controls) - k * brief, slots * k),
    }
    rows = {}
    require(set(data["paired"]) == set(expected), "contrast set")
    for key, (net, divisor) in expected.items():
        field = data["paired"][key]
        freq = field["frequency"]
        require(sum(v for x, v in freq) == n and field["denominator"] == divisor, key)
        require(sum(x*v for x, v in freq) == net and all(v > 0 for x, v in freq), key)
        if "decisions" in field:
            down, same, up = field["decisions"]
            require(up - down == net and up + same + down == n * slots, key)
            require([sum(column) for column in zip(*field["switches"])] == [down, up], key)
            require(sum(abs(x)*v for x, v in freq) + 2*field["offsetting_boards"] == down+up, key)
            keep = field["untied"]
            dropped = n*slots - sum(keep)
            require(max(field["tied"]) <= dropped <= sum(field["tied"]), key)
            require(all(0 <= a <= b for a, b in zip(keep, field["decisions"])), key)
        exact, cdf = empirical_interval(freq, n, divisor)
        mean = Fraction(net, n * divisor)
        recorded = field["reported_interval"]
        require(recorded[0] <= recorded[1], key)
        # The recorded draws depend on the order of the original sample.
        # Their upper limit for the interaction is one count above the exact limit.
        differences = [a - float(b) for a, b in zip(recorded, exact)]
        expected_shift = 1/(n*divisor) if key == "interaction" else 0
        require(abs(differences[0]) < 1e-12 and abs(differences[1]-expected_shift) < 1e-12, key)
        rows[key] = {"mean_pp": float(100*mean), "recorded_95_pp": [100*p for p in recorded],
                     "exact_95_pp": [float(100*p) for p in exact], "cdf_at_zero": float(cdf)}
    return rows


def histogram(values, start=0):
    return [[start+i, y] for i, y in enumerate(values)]


def survival(values):
    return [[x, sum(values[x:])] for x in range(1, len(values))]


def replay():
    payload = (HERE / "figures.json").read_bytes()
    require(hashlib.sha256(payload).hexdigest() == INPUT, "aggregate file identity")
    d = json.loads(payload)
    sample = d["sample"]
    n, slots, old = sample["new_boards"], sample["assignments"], sample["prior_boards"]
    require((n, slots, old, sample["wordings"]) == (72, 2, 24, 4), "sample")
    for source in ("routes", "diagnostic"):
        for name, row in d[source].items():
            counts = row["per_board"]
            require(len(counts) == slots+1 and sum(counts) == n, name)
            require(len(row["positions"]) == slots and total(counts) == sum(row["positions"]), name)
            require(min(row["positions"]) >= counts[2] and max(row["positions"]) <= n, name)
            if source == "routes":
                require(row["reordered"] == [0, n], name)
    paired = paired_checks(d, n, slots)
    first = {key: histogram(d["routes"][key]["per_board"]) for key in ("omitted", "brief", "matched")}
    second = {}
    for key in ("diagnostic", "diagnostic_omitted"):
        freq = dict(d["paired"][key]["frequency"])
        second[key] = [[x, freq.get(x, 0)] for x in range(-slots, slots+1)]
    third = {}
    trials = 0
    for key, row in d["meaning"].items():
        m = row["units"]
        trials += row["trials"]
        require(m == (12 if key.startswith("everyday") else n), key)
        require(sum(row["counts"]) == m and row["trials"] == slots*m, key)
        require(total(row["counts"]) == row["sleep"] == sum(row["by_position"]) and row["ties"] == 0, key)
        if key in ("morning-brief", "morning-explicit", "everyday-brief"):
            third[key.replace("-", "_")] = histogram([100*i/m for i in row["counts"]])
    require(trials == 912, "meaning checks")
    tokens = d["translations"]
    require(tokens["both_maze_words"] == tokens["maze_requests"] == n*slots*3, "translations")
    require(all(0 <= x <= tokens["per_quoted_phrase"] == n for x in tokens["quoted_sleep_hits"].values()), "quotes")
    fmt = d["format"]
    agree = fmt["agreements"]
    require(all(sum(a) == n and len(a) == 5 for a in agree.values()), "agreement denominators")
    consistent = sum(c["per_board"][0]+c["per_board"][2] for c in d["routes"].values())
    require(total(agree["A_first"]) == consistent, "agreement counts")
    require(total(agree["B_first"]) == 0 and total(agree["names"]) == 4*n, "format checks")
    fourth = {k.lower(): survival(v) for k, v in agree.items()}
    fifth, totals, trace = {}, {}, []
    for mode in ("reference", "diagnostic"):
        group = fmt[mode]
        require(group["named_opens"] == group["b_first_B"] == 4*n*slots, mode)
        direct = group["directed"]
        for request, formats in direct.items():
            for style, counts in formats.items():
                require(sum(counts) == old and len(counts) == 5, style)
                totals["_".join([mode, request, style])] = total(counts)
        if mode == "reference":
            fifth["letters"] = survival(direct["keep"]["letters"])
        else:
            require(fifth["letters"] == survival(direct["keep"]["letters"]), "letters")
        fifth[mode] = survival(direct["keep"]["names"])
    # Same 24 boards. Compare keep vs open at each threshold, in the reference run.
    ref = fmt["reference"]["directed"]
    for t in range(1, 5):
        trace.append([[sum(ref[goal][style][t:]) for goal in ("keep", "open")]
                      for style in ("letters", "names")])
    result = {"points": {"1": first, "2": second, "3": third, "4": fourth, "5": fifth},
              "frames": {"5": {"reference": trace}}}
    return result, {"contrasts": paired, "directed_correct_out_of_96": totals}


def main():
    result, stats = replay()
    if sys.argv[1:] == ["--check"]:
        saved = json.loads((HERE / "results.json").read_bytes())
        rows = saved["records"]
        row = rows[0]
        require(row["id"] == "recount" and row["params"] == PARAMS, "stored parameters")
        require(len(rows) == 1 and all(row[k] == v for k, v in result.items()), "published series")
        print(json.dumps(stats, indent=2, allow_nan=False))
        print("Verified 5 figures, 7 paired contrasts and 8 instruction checks.")
    else:
        require(len(sys.argv) == 1, "use --check for the archive replay")
        job = json.load(sys.stdin)
        require(job["id"] == "recount" and job["params"] == PARAMS, "run specification")
        print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    main()
