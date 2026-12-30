"""Exploratory compression of the original 4/8-channel MNIST network.

One matched full-precision fit and three quantization-aware fits per file and seed.
Serialize all inference parameters, reopen with the fixed NumPy decoder and test.
"""

from pathlib import Path
import sys, os, json, importlib.util, time, multiprocessing as mp, tempfile
from concurrent.futures import ProcessPoolExecutor

HERE = Path(__file__).resolve().parent
primary = Path(
    os.environ.get("MNIST_PRIMARY", HERE.parents[1] / "mnist-training-bytes")
)
spec = importlib.util.spec_from_file_location("mnist_core", primary / "run.py")
core = importlib.util.module_from_spec(spec)
spec.loader.exec_module(core)
import tiny

t, np, F = core.t, core.np, core.F
BITS = [2, 4, 8]
GROUPS = {
    "one": ("distill", 1, "width-one"),
    "near": ("near", 1, None),
    "ten": ("distill", 10, "width-ten"),
    "full": ("full", 0, "full"),
}
WARM = 200


@t.no_grad()
def quantize(weight, bits):
    # Symmetric levels use all available codes, e.g. -3, -1, 1, 3.
    x = weight.flatten(1)
    limit = 2**bits - 1
    if bits == 2:
        scale = x.square().mean(1, keepdim=True).sqrt() * 0.5
    else:
        scale = x.abs().amax(1, keepdim=True) / limit
    for k in range(3):
        scale = scale.clamp_min(1e-9)
        levels = ((x / scale + limit) * 0.5).round().clamp(0, limit) * 2 - limit
        if k != 2:
            scale = (x * levels).sum(1, keepdim=True) / levels.square().sum(
                1, keepdim=True
            )
    return levels, scale


def fake(weight, bits):
    codes, scale = quantize(weight, bits)
    # Use the quantized forward pass and an identity derivative for master weights.
    return (codes * scale).view_as(weight) + (weight - weight.detach())


def fit(data, seed, bits, steps=1000, warm=WARM):
    x, y = data
    t.manual_seed(seed + 123)
    g = t.Generator().manual_seed(seed + 7123)
    a = t.Generator().manual_seed(seed + 9123)
    net = core.net(4)
    initial = core.sha(core.statebytes(net))
    opt = t.optim.AdamW(net.parameters(), lr=0.004)
    sch = t.optim.lr_scheduler.CosineAnnealingLR(opt, steps, eta_min=0.00015)
    for j in range(steps):
        idx = t.randint(len(x), (64,), generator=g)
        z = core.augment(x[idx], a, "all")
        net.train()
        opt.zero_grad(set_to_none=True)
        if j < warm:
            z = net(z)
        else:
            for i in [0, 4]:
                z = F.conv2d(z, fake(net[i].weight, bits), padding=1)
                z = net[i + 3](net[i + 2](net[i + 1](z)))
            z = F.linear(net[8](z), fake(net[9].weight, bits), net[9].bias)
        loss = F.cross_entropy(z, y[idx])
        loss.backward()
        opt.step()
        sch.step()
    assert t.isfinite(loss)
    return net.eval(), initial


@t.no_grad()
def pack(net, bits):
    hdr = []
    codes = []
    limit = 2**bits - 1
    for i in (0, 4, 9):
        q, s = quantize(net[i].weight, bits)
        s = s.flatten()
        if i == 9:
            b = net[i].bias
        else:
            norm = net[i + 1]
            factor = norm.weight / (norm.running_var + norm.eps).sqrt()
            b = norm.bias - norm.running_mean * factor
            s = s * factor
        hdr.append(t.stack([s, b], 1))
        codes.append(((q + limit) / 2).byte().flatten())
    header = t.cat(hdr).numpy().astype("<f2")
    src = t.cat(codes).numpy()
    assert len(src) == 1044 and header.shape == (22, 2) and np.isfinite(header).all()
    arr = np.unpackbits(src[:, None], axis=1)[:, -bits:].copy()
    data = header.tobytes() + np.packbits(arr).tobytes()
    assert len(data) == 88 + 1044 * bits // 8
    offset = 0
    channel = 0
    for w, b in tiny.decode(data):
        n = len(b)
        sb = header[channel : channel + n].astype("f")
        levels = src[offset : offset + w.size].astype("f") * 2 - limit
        assert np.array_equal(b, sb[:, 1])
        assert np.array_equal(w.reshape(n, -1), levels.reshape(n, -1) * sb[:, :1])
        offset += w.size
        channel += n
    return data


def job(args):
    name, seed, smoke = args
    src, k, reference = GROUPS[name]
    start = time.monotonic()
    if src == "full" or smoke:
        u, y = core.read("train")
        data = (core.preprocess(u), y)
        inp = core.DIGEST
    else:
        payload = core.saved(src, k, seed)
        data = core.unpack(payload)
        inp = core.sha(payload)
    if smoke:
        u, y = u[:128], y[:128]
    else:
        u, y = core.read("test")
    ticks = 3 if smoke else core.STEPS
    ev = core.preprocess(u), y
    stats, preds, net = core.train(data, ev, seed, 4, "all", steps=ticks)
    assert stats["state_bytes"] == 4424
    if reference and not smoke:
        ref = core.OUT / reference / str(seed)
        doc = json.loads((ref / "observations.json").read_text())["rows"]["4"]
        assert doc["state_sha"] == stats["state_sha"] and inp == doc["data_sha"]
        assert (ref / "w4-1000.u8").read_bytes() == preds["1000"].tobytes()
    temp = tempfile.TemporaryDirectory() if smoke else None
    loc = Path(temp.name) if smoke else HERE / "raw" / name / str(seed)
    loc.mkdir(parents=True, exist_ok=True)
    (loc / "fp.u8").write_bytes(preds[str(ticks)].tobytes())
    rows = {}
    for bits in BITS:
        trained, start_sha = fit(data, seed, bits, ticks, 1 if smoke else WARM)
        assert start_sha == stats["initial"]
        for target, model in [("post", net), ("aware", trained)]:
            tag = f"{target}{bits}"
            buf = pack(model, bits)
            p = loc / (tag + ".bin")
            p.write_bytes(buf)
            labels = tiny.predict(u, p)
            assert labels.shape == (len(y),) and labels.max() < 10
            (loc / (tag + ".u8")).write_bytes(labels.tobytes())
            rows[tag] = dict(
                bits=bits,
                method=target,
                correct=int((labels == y.numpy()).sum()),
                size=p.stat().st_size,
                digest=core.sha(p.read_bytes()),
                state_sha=core.sha(core.statebytes(model)),
            )
    result = dict(
        name=name,
        seed=seed,
        source=inp,
        fp=stats,
        rows=rows,
        seconds=time.monotonic() - start,
        source_sha=core.sha(Path(__file__).read_bytes()),
        decoder_sha=core.sha(Path(tiny.__file__).read_bytes()),
    )
    if smoke:
        assert (loc / "aware2.bin").stat().st_size == 349
        assert tiny.predict(u[:0], loc / "post2.bin").shape == (0,)
        try:
            tiny.decode(buf[:-1])
        except ValueError:
            pass
        else:
            raise ValueError("Truncated model accepted")
        temp.cleanup()
    else:
        core.write_json(loc / "observations.json", result)
    return result


if __name__ == "__main__":
    core.check_data()
    if "--smoke" in sys.argv:
        job(("full", 1103, True))
        print(
            "PASS. All encoders and decoders, empty batch and invalid length, training set only."
        )
        sys.exit(0)
    s = json.load(sys.stdin)
    name = s["id"]
    params = s["params"]
    assert params["seeds"] == core.SEEDS and params["steps"] == core.STEPS == 1000
    assert params["bits"] == BITS and params["warmup"] == WARM
    assert params["primary_sha"] == core.sha((primary / "run.py").read_bytes())
    assert params["decoder_sha"] == core.sha(Path(tiny.__file__).read_bytes())
    assert params["input_sha"] == core.DIGEST
    with ProcessPoolExecutor(
        max_workers=int(os.environ.get("PACK_WORKERS", 3)),
        mp_context=mp.get_context("spawn"),
    ) as pool:
        runs = list(pool.map(job, [(name, seed, False) for seed in core.SEEDS]))

    def mean(target):
        return [
            [
                runs[0]["rows"][f"{target}{b}"]["size"],
                sum(r["rows"][f"{target}{b}"]["correct"] for r in runs) / 500,
            ]
            for b in BITS
        ]

    points = {"2": {name: mean("aware")}}
    if name == "one":
        points["1"] = {"post": mean("post"), "aware": mean("aware")}
    print(json.dumps({"points": points}))
