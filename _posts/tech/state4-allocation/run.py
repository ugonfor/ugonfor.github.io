"""Aggregate replay of 16K-trained state QAT. Standard library, no model files."""
import hashlib
import itertools
import json
import math
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
SHA = "7f49b09582f16f2774e2ef8d8c60820791c0bb899cee59485be60cf15ab3bbd9"
PARAMS = {"fits": 5, "spans": 2, "documents": 8, "questions": 128, "aggregate_sha256": SHA}
METHODS = "PABFGT"


def require(test, why):
    if not test:
        raise ValueError(why)


def mean(values):
    values = list(values)
    return math.fsum(values)/len(values)


def ordered(values):
    return [[i, x] for i, x in enumerate(sorted(values), 1)]


def resampling_grid(shifts):
    """Exact bootstrap distribution for five fits crossed with eight documents.

    Each draw of a fit or document selects the same cluster in both conditions.
    Compress the 5**5 fit selections to multisets. For each multiset, count
    possible sums over eight independent document draws by convolution.
    """
    require(len(shifts) == 5 and all(len(row) == 8 for row in shifts), "resampling axes")
    dist = Counter()
    for fits in itertools.combinations_with_replacement(range(5), 5):
        multiplicity = math.factorial(5) // math.prod(math.factorial(x) for x in Counter(fits).values())
        weights = Counter(sum(shifts[i][j] for i in fits) for j in range(8))
        sums = {0: multiplicity}
        for _ in range(8):
            updated = Counter()
            for x, frequency in weights.items():
                for s, mass in sums.items():
                    updated[s+x] += frequency*mass
            sums = updated
        dist.update(sums)
    size = 5**5 * 8**8
    require(sum(dist.values()) == size, "bootstrap count")
    require(sum(x*f for x, f in dist.items()) == size*sum(map(sum, shifts)), "bootstrap mean")
    bounds, count = [], 0
    for x, frequency in sorted(dist.items()):
        count += frequency
        while len(bounds) < 2 and 40*count >= (1,39)[len(bounds)]*size:
            bounds.append(100*x/(5*128))
    return bounds


def model_results(d, model):
    data = d["models"][model]
    methods = data["conditions"]
    require(set(methods) == set(METHODS), "conditions")
    require(data["answer_tokens"] == (6 if model=="qwen" else 2), "answer tokenization")
    output = {}
    for label, trials in methods.items():
        require(len(trials) == (5 if label in "FG" else 1), "static versus learned")
        for row in trials:
            require(len(row["hits"]) == len(row["windows"]) == 8, "document and window counts")
            require(all(isinstance(x, int) and 0 <= x <= 16 for x in row["hits"]), "exact answers")
            require(len(row["tails"]) == 2 and all(len(a)==4 for a in row["tails"]), "64K tails")
            require(all(math.isfinite(x) and x > 0 for x in row["windows"] + sum(row["tails"], [])), "loss")
        ends = [[mean(fit["tails"][s][i] for fit in trials) for i in range(4)] for s in range(2)]
        nll = mean(mean(fit["windows"]) for fit in trials)
        counts = [sum(fit["hits"]) for fit in trials]
        output[label] = {"test_nll": nll, "test_perplexity": math.exp(nll), "correct": mean(counts),
                         "by_fit": counts, "spans": ends, "tail_means": [mean(x) for x in zip(*ends)]}
    b = methods["B"][0]
    gains = [b["windows"][j]-mean(row["windows"][j] for row in methods["G"]) for j in range(8)]
    shifts = [sum(row["hits"])-sum(b["hits"]) for row in methods["G"]]
    words, recall = ordered(gains), ordered(shifts)
    tail, frames = {}, []
    for label in "BGT":
        tail[label.lower()+"_"+model] = [[n//1024, value] for n, value in zip(d["endpoints"], output[label]["tail_means"])]
    for i in range(4):
        frames.append([[output[k]["spans"][span][i] for k in "GT"] for span in (0,1)])
    effects = {}
    for baseline in "BFT":
        pairs = []
        wins = 0
        for i, trial in enumerate(methods["G"]):
            ref = methods[baseline][i if baseline=="F" else 0]
            pairs.append([x-y for x, y in zip(trial["hits"], ref["hits"])])
            wins += sum(trial["tails"][s][-1] < ref["tails"][s][-1] for s in (0,1))
        recorded = data["intervals_pp"][baseline]
        exact = resampling_grid(pairs)
        effects["G-"+baseline] = {"delta_pp": mean(map(sum, pairs))*100/128,
                                  "recorded_95_pp": recorded, "exact_95_pp": exact,
                                  "lower_loss_at_64K_out_of_10": wins}
    return words, recall, tail, frames, {"methods": output, "comparisons": effects}


def storage(d):
    spec = d["design"]
    elements = spec["layers"]*spec["heads"]*spec["head_dim"]**2
    scales = elements//spec["scale_every"] * spec["scale_bits"]//8
    shared = {k: v["adapter_params"]*spec["adapter_bits"]//8 for k,v in d["models"].items()}
    gz, tz = (elements*b//8 + scales for b in (4,5))
    require((elements, gz, tz) == (4718592, 2506752, 3096576), "theoretical payload")
    curves = {"t_state": [[n, tz*n/2**20] for n in range(1,11)]}
    for model, extra in shared.items():
        curves[model+"_g"] = [[n, (extra+gz*n)/2**20] for n in range(1,11)]
    return curves, {"G_bytes": gz, "T_bytes": tz, "shared_adapter_bytes": shared}


def replay():
    b = (HERE/"figures.json").read_bytes()
    require(hashlib.sha256(b).hexdigest()==SHA, "aggregate hash")
    d = json.loads(b)
    require(d["endpoints"] == [4096,16384,32768,65536], "evaluation positions")
    points, frames, audit = {"1": {}, "2": {}}, {}, {}
    for fig, model in zip(("3","4"), ("qwen","raon")):
        series = "g_"+model
        words, recall, tail, trace, stats = model_results(d, model)
        points["1"]["loss_"+model] = words
        points["2"]["hits_"+model] = recall
        points[fig] = tail
        frames[fig] = {series: trace}
        audit[model] = stats
    points["5"], audit["storage"] = storage(d)
    return {"points": points, "frames": frames}, audit


if __name__ == "__main__":
    answer, stats = replay()
    if sys.argv[1:] == ["--check"]:
        records = json.loads((HERE/"results.json").read_bytes())["records"]
        require(len(records)==1 and records[0]["params"]==PARAMS, "record")
        require(all(records[0][k]==v for k,v in answer.items()), "chart mismatch")
        print(json.dumps(stats, indent=2, allow_nan=False))
        print("Verified 5 charts and counted the bootstrap distribution for 6 paired contrasts.")
    else:
        require(len(sys.argv)==1, "use --check for the archive replay")
        job = json.load(sys.stdin)
        require(job["id"]=="recount" and job["params"]==PARAMS, "plan")
        print(json.dumps(answer, allow_nan=False))
