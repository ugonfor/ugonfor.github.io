"""Compare real-candidate search and editing with the same observations and view draws."""

import os, sys, json, time, importlib.util, multiprocessing as mp, lzma, hashlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HOME = Path(__file__).resolve().parent
CORE = HOME / "core"
MODELS = CORE / "packed" / "mnist-packed-cnn"
os.environ["MNIST_PRIMARY"] = str(CORE / "mnist-training-bytes")
os.environ.setdefault("MNIST_NPZ", str(HOME.parent / "data" / "mnist.npz"))
sys.path.insert(0, str(MODELS))
spec = importlib.util.spec_from_file_location("packed_methods", MODELS / "run.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
c = m.core
t, np, F = c.t, c.np, c.F
reference = json.loads((HOME / "baselines.json").read_text())
OUT = Path(os.environ.get("SELECTION_OUT", HOME / "raw"))
SEEDS = list(range(7001, 7033))


@t.no_grad()
def score(cand, features, gen):
    warped = c.warp(
        cand.reshape(10, 7, 12, 12).repeat_interleave(64, 0), gen, 1.0, 0.42
    )
    view = (
        c.features(warped.reshape(-1, 1, 12, 12)).reshape(10, 64, 7, -1).transpose(1, 2)
    )
    distance = 1 - t.bmm(view.reshape(10, 7 * 64, -1), features.transpose(1, 2))
    d = distance.view(10, 7, 64, 128)
    cost = d.amin(2).mean(2) + 0.15 * d.amin(3).mean(2)
    a = cand.view(10, 7, 12, 12)
    cost += 0.025 * (
        a.diff(dim=2).abs().mean((2, 3)) + a.diff(dim=3).abs().mean((2, 3))
    )
    assert t.isfinite(cost).all()
    return cost


@t.no_grad()
def search(data, seed, rounds=100):
    x, y = data
    anchors, group = c.anchors(x, y, 1, seed)
    g = t.Generator().manual_seed(seed + 2707)
    proposal = t.Generator().manual_seed(seed + 80001)
    copy = t.Generator()
    members = [t.where(group == j)[0] for j in range(10)]
    ids = []
    for k, ii in enumerate(members):
        pool = ii[ii != anchors[k]]
        take = pool[t.randperm(len(pool), generator=proposal)[: 6 * rounds]]
        assert take.unique().numel() == 6 * rounds and t.all(y[take] == k)
        ids.append(take)
    ids = t.stack(ids).reshape(10, rounds, 6)
    start = (x[anchors] >= 0.35).float()
    edits = start.flatten(1).clone()
    winner = anchors.clone()
    idx = t.arange(10)
    trace = []
    matched = hashlib.sha256()
    for r in range(rounds):
        targets = t.stack([a[t.randint(len(a), (128,), generator=g)] for a in members])
        real = c.features(x[targets.flatten()]).reshape(10, 128, -1)
        options = edits[:, None, :].repeat(1, 7, 1)
        near = F.avg_pool2d(edits.view(10, 1, 12, 12), 3, 1, 1).view(10, -1)
        border = ((near > 0) & (near < 1)).float()
        for _ in range(1 + int(r % 3 == 2)):
            loc = t.multinomial(border, 6, generator=g)[:, :, None]
            options[:, 1:].scatter_(2, loc, 1 - options[:, 1:].gather(2, loc))
        choices = t.cat([winner[:, None], ids[:, r]], 1)
        candidates = (x[choices] >= 0.35).float().view(10, 7, 144)
        state = g.get_state()
        copy.set_state(state)
        matched.update(targets.numpy().tobytes())
        matched.update(state.numpy().tobytes())
        e = score(options, real, g)
        a = score(candidates, real, copy)
        assert t.equal(g.get_state(), copy.get_state())
        if r == 0:
            assert t.equal(e[:, 0], a[:, 0])
        ix = e.argmin(1)
        sel = a.argmin(1)
        edits = options[idx, ix]
        winner = choices[idx, sel]
        trace.append(
            dict(
                chosen=winner.tolist(),
                best_real=sel.tolist(),
                best_edit=ix.tolist(),
                score_real=a[idx, sel].tolist(),
                score_edit=e[idx, ix].tolist(),
            )
        )
    assert t.equal(y[winner], idx)
    saved = {
        "center": c.pack(start, idx),
        "chosen": c.pack((x[winner] >= 0.35).float(), idx),
        "edited": c.pack(edits.view_as(start), idx),
    }
    assert all(len(v) == 345 for v in saved.values())
    return saved, dict(
        anchors=anchors.tolist(),
        selected=winner.tolist(),
        proposed=ids.tolist(),
        trace=trace,
        matched_draws=matched.hexdigest(),
    )


def worker(seed):
    begin = time.monotonic()
    x, y = c.read("train")
    inputs, d = search((c.preprocess(x), y), seed)
    d["search_seconds"] = time.monotonic() - begin
    archived = reference[str(seed)]
    assert c.sha(inputs["center"]) == archived["inputs"]["real10"]
    assert c.sha(inputs["edited"]) == archived["inputs"]["dist10"]
    loc = OUT / str(seed)
    loc.mkdir(exist_ok=False, parents=True)
    for name, payload in inputs.items():
        (loc / (name + ".py")).write_bytes(payload)
    d["files"] = {k: c.sha(v) for k, v in inputs.items()}
    d["seed"] = seed
    d["program"] = c.sha(Path(__file__).read_bytes())
    d["models"] = {}
    data = c.unpack((loc / "chosen.py").read_bytes())
    u, labels = c.read("test")
    for bits in [2, 4]:
        start = time.monotonic()
        net, initial = m.fit(data, seed, bits)
        assert initial == archived["initial"]
        model = m.pack(net, bits)
        p = loc / f"chosen-{bits}.bin"
        p.write_bytes(model)
        assert len(model) == {2: 349, 4: 610}[bits]
        out = m.tiny.predict(u, p)
        assert len(out) == 10000 and out.max() < 10
        (loc / f"chosen-{bits}.u8").write_bytes(out.tobytes())
        d["models"][str(bits)] = dict(
            initial=initial,
            state=c.sha(model),
            count=int((out == labels.numpy()).sum()),
            seconds=time.monotonic() - start,
        )
    d["elapsed"] = time.monotonic() - begin
    c.write_json(loc / "measurements.json", d)
    return d["models"]


def main():
    c.check_data()
    plan = json.loads((HOME / "plan.json").read_text())["runs"][0]
    p = plan["params"]
    assert p["seeds"] == SEEDS and p["bits"] == [2, 4] and p["steps"] == 1000
    assert [
        p[k] for k in ("rounds", "proposals", "views", "targets", "training_file_bytes")
    ] == [100, 6, 64, 128, 345]
    assert p["input"] == c.DIGEST
    for path, digest in p["hashes"].items():
        assert c.sha((HOME / path).read_bytes()) == digest
    if "--smoke" in sys.argv:
        x, y = c.read("train")
        data = c.preprocess(x[:12000]), y[:12000]
        test, d = search(data, 77, 3)
        start, groups = c.anchors(*data, 1, 77)
        expected, _ = c.refine(
            data[0], groups, (data[0][start] >= 0.35).float(), 77, rounds=3
        )
        assert c.pack(expected, t.arange(10)) == test["edited"]
        net, _ = m.fit(c.unpack(test["chosen"]), 77, 2, steps=3, warm=1)
        assert len(m.pack(net, 2)) == 349
        print(
            "Verified shared draws, edit trajectory, image IDs and 349-byte export on training data."
        )
        return
    if "--replay" not in sys.argv:
        assert json.load(sys.stdin)["params"] == p
    if OUT.exists() and any(OUT.iterdir()):
        raise ValueError("Use an empty SELECTION_OUT")
    bank = lzma.decompress((HOME / "baselines.xz").read_bytes())
    assert len(bank) == 4 * len(SEEDS) * 10000
    with ProcessPoolExecutor(
        max_workers=int(os.environ.get("SELECTION_WORKERS", 4)),
        mp_context=mp.get_context("spawn"),
    ) as pool:
        rows = []
        for i, item in enumerate(pool.map(worker, SEEDS)):
            rows.append(item)
            print(f"{i + 1}/{len(SEEDS)} paired seeds", file=sys.stderr, flush=True)
    _, y = c.read("test")
    curves = {}
    for name in ("center", "chosen", "edited"):
        values = []
        for bits, size in [(2, 349), (4, 610)]:
            totals = []
            for seed, r in zip(SEEDS, rows, strict=True):
                if name == "chosen":
                    totals.append(r[str(bits)]["count"])
                else:
                    key = ("real10" if name == "center" else "dist10") + f"-{bits}"
                    b = reference[str(seed)]["arrays"][key]
                    raw = bank[b["offset"] : b["offset"] + 10000]
                    assert c.sha(raw) == b["sha"]
                    n = int((np.frombuffer(raw, np.uint8) == y.numpy()).sum())
                    assert n == b["correct"]
                    totals.append(n)
            values.append([size, sum(totals) / (100 * len(SEEDS))])
        curves[name] = values
    print(json.dumps(dict(points={"1": curves})))


if __name__ == "__main__":
    main()
