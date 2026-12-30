"""MNIST in a Python file. Run from this folder with plan.json and Python 3.12.

One plan entry on stdin produces a chart measurement on stdout. With --all,
write all raw observations and summary points to an empty output directory.
Use --smoke for a small training-only boundary check. Use --demo to train one
student using only the first archived capsule and evaluate on MNIST.
"""

import os

for key in (
    "VECLIB_MAXIMUM_THREADS",
    "OMP_NUM_THREADS",
    "OPENBLAS_NUM_THREADS",
    "MKL_NUM_THREADS",
):
    os.environ[key] = "1"

import argparse
import base64
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
import multiprocessing
from pathlib import Path
import platform
import sys
import time
from urllib.request import urlopen

import numpy as np
import scipy
import torch as t
from torch import nn
from torch.nn import functional as F

t.set_num_threads(1)
t.set_num_interop_threads(1)
t.use_deterministic_algorithms(True)
HERE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("MNIST_NPZ", HERE / "mnist.npz"))
OUT = Path(os.environ.get("MNIST_OUT", HERE / "raw"))
SOURCE = "https://storage.googleapis.com/tensorflow/tf-keras-datasets/mnist.npz"
DIGEST = "731c5ac602752760c8e48fbffcf8c3b850d9dc2a2aedcf2cc48468fc17b673d1"
SEEDS = [1103, 2207, 3301, 4409, 5519]
COUNTS = [1, 2, 5, 10]
WIDTHS = [4, 8, 12, 16, 24]
BANKS = [1, 64, 128, 256, 512, 1024]
STEPS = 1000
TRACE = [25, 50, 100, 200, 400, 700, 1000]
BATCH = 64
BASE = 12
WORKERS = int(os.environ.get("MNIST_WORKERS", 3))


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def write_json(dest, obj):
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(
        json.dumps(obj, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    )


def check_data():
    if not DATA.is_file():
        buf = urlopen(SOURCE, timeout=90).read()
        assert sha(buf) == DIGEST
        DATA.parent.mkdir(exist_ok=True, parents=True)
        DATA.write_bytes(buf)
    assert sha(DATA.read_bytes()) == DIGEST, "Unexpected MNIST file"


def preprocess(u):
    return F.avg_pool2d(t.from_numpy(u)[:, None, 2:26, 2:26].float(), 2) / 255


def read(split):
    with np.load(DATA, allow_pickle=False) as z:
        x, y = z["x_" + split], z["y_" + split]
    count = {"train": 60000, "test": 10000}[split]
    assert (
        x.shape == (count, 28, 28)
        and y.shape == (count,)
        and x.dtype == y.dtype == np.uint8
    )
    return x, t.from_numpy(y).long()


def pack(x, y):
    """Data and hard labels as standalone ASCII Python, with no external file."""
    assert x.shape == (len(y), 1, 12, 12) and len(y) % 10 == 0
    assert t.equal(y, t.arange(len(y)) % 10) and ((x == 0) | (x == 1)).all()
    packed = np.packbits(x.numpy().astype("uint8")).tobytes()
    src = base64.b85encode(packed).decode()
    code = f"""import numpy as n,base64
x=n.unpackbits(n.frombuffer(base64.b85decode('{src}'),'B')).reshape(-1,12,12)
y=n.arange(len(x))%10
""".encode()
    assert len(code) == 120 + 225 * (len(y) // 10)
    return code


def unpack(code):
    """Parse our fixed literal format without executing downloaded code."""
    src = code.split(b"b85decode('", 1)[1].split(b"')", 1)[0]
    arr = np.frombuffer(base64.b85decode(src), np.uint8)
    x = t.from_numpy(np.unpackbits(arr).reshape(-1, 1, 12, 12)).float()
    y = t.arange(len(x)) % 10
    assert pack(x, y) == code
    return x, y


def anchors(x, y, k, seed, random=False):
    """Group only within each digit. The ID order is 0 to 9, repeated k times."""
    gen = t.Generator().manual_seed(seed)
    ids = []
    group = t.empty_like(y)
    for c in range(10):
        ix = t.where(y == c)[0]
        z = x[ix].flatten(1)
        pick = t.randperm(len(ix), generator=gen)[:k]
        if not random:
            if k == 1:
                mu = z.mean(0, keepdim=True)
            else:
                mu = z[pick]
                for _ in range(12):
                    lab = ((mu * mu).sum(1) * 0.5 - z @ mu.T).argmin(1)
                    a = F.one_hot(lab, k).float()
                    assert (a.sum(0) > 0).all()
                    mu = (a.T @ z) / a.sum(0).view(-1, 1)
            dist = (z * z).sum(1)[:, None] * 0.5 - z @ mu.T + (mu * mu).sum(1) * 0.5
            lab = dist.argmin(1)
            mask = F.one_hot(lab, k).bool()
            assert mask.any(0).all()
            pick = dist.masked_fill(~mask, t.inf).argmin(0)
            group[ix] = lab * 10 + c
        assert pick.unique().numel() == k
        ids.append(ix[pick])
    chosen = t.stack(ids, 1).flatten()
    assert t.equal(y[chosen], t.arange(10 * k) % 10)
    assert random or t.equal(group[chosen], t.arange(k * 10))
    return chosen, None if random else group


_axis = (t.arange(12) + 0.5) / 6 - 1
_yy, _xx = t.meshgrid(_axis, _axis, indexing="ij")
GRID = t.stack([_xx, _yy], -1)[None]


def warp(x, gen, scale, elastic):
    """All channels of one image share one sampling grid."""
    m = len(x)
    a, b, c, d, e, f = ((2 * t.rand(m, 6, generator=gen) - 1) * scale).unbind(1)
    rot = 0.24 * a
    mat = t.stack(
        [1 + 0.16 * b, rot + 0.30 * c, e * 0.13, -rot, 1 + 0.16 * d, f * 0.13], 1
    ).reshape(-1, 2, 3)
    grid = (
        t.bmm(GRID.reshape(1, -1, 2).expand(m, -1, -1), mat[:, :, :2].transpose(1, 2))
        + mat[:, None, :, 2]
    )
    offset = t.randn(m, 2, 3, 3, generator=gen) * elastic * scale / 6
    field = F.interpolate(
        offset, (12, 12), mode="bicubic", align_corners=False
    ).permute(0, 2, 3, 1)
    return F.grid_sample(x, grid.view(m, 12, 12, 2) + field, align_corners=False)


def features(f):
    """Ink values and four pooled absolute directional differences."""
    z = F.pad(f, (1, 1, 1, 1))
    gx = z[:, :, 1:-1, 2:] - z[:, :, 1:-1, :-2]
    gy = z[:, :, 2:, 1:-1] - z[:, :, :-2, 1:-1]
    edges = t.cat([gx, gy, (gx + gy) * 0.707, (gx - gy) * 0.707], 1)
    representation = t.cat(
        [f.flatten(1), F.avg_pool2d(edges.abs(), 2).flatten(1) * 1.4], 1
    )
    return F.normalize(representation, dim=1)


@t.no_grad()
def refine(x, group, base, seed, rounds=100, track=False):
    """Flip one or two bits. Score against real handwriting in the same group."""
    gen = t.Generator().manual_seed(seed + 2707)
    n, views, batch, p = 10, 64, 128, 6
    blocks = []
    snapshots = []
    for start in range(0, len(base), n):
        members = [t.where(group == i)[0] for i in range(start, start + n)]
        state = base[start : start + n].flatten(1).clone()
        initial = state.clone()
        for step in range(rounds):
            indices = t.stack(
                [idx[t.randint(len(idx), (batch,), generator=gen)] for idx in members]
            )
            real = x[indices.flatten()]
            cand = state[:, None, :].repeat(1, p + 1, 1)
            near = F.avg_pool2d(state.view(n, 1, 12, 12), 3, 1, 1).view(n, -1)
            border = ((near > 0) & (near < 1)).float()
            assert (border.sum(1) >= p).all()
            for _ in range(1 + int(step % 3 == 2)):
                slots = t.multinomial(border, p, generator=gen)[:, :, None]
                cand[:, 1:].scatter_(2, slots, 1 - cand[:, 1:].gather(2, slots))
            # The 7 candidates share exactly the same 64 deformations per group.
            sy = warp(
                cand.reshape(n, p + 1, 12, 12).repeat_interleave(views, 0),
                gen,
                1.0,
                0.42,
            )
            z = (
                features(sy.reshape(-1, 1, 12, 12))
                .reshape(n, views, p + 1, -1)
                .transpose(1, 2)
            )
            r = features(real).reshape(n, batch, -1)
            dist = 1 - t.bmm(z.reshape(n, (p + 1) * views, -1), r.transpose(1, 2))
            dist = dist.view(n, p + 1, views, batch)
            cost = dist.amin(2).mean(2) + 0.15 * dist.amin(3).mean(2)
            img = cand.view(n, p + 1, 12, 12)
            tv = img.diff(dim=2).abs().mean((2, 3)) + img.diff(dim=3).abs().mean((2, 3))
            cost += 0.025 * tv
            assert t.isfinite(cost).all()
            best = cost.argmin(1)
            state = cand[t.arange(n), best]
            if track and (step + 1) in (1, 5, 10, 25, 50, 75, 100):
                snapshots.append(
                    dict(
                        round=step + 1,
                        bits_changed=int((state != initial).sum()),
                        before=cost[:, 0].mean().item(),
                        after=cost[t.arange(n), best].mean().item(),
                        masks=np.packbits(state.numpy().astype("uint8"))
                        .tobytes()
                        .hex(),
                    )
                )
        blocks.append(state.reshape(n, 1, 12, 12))
    return t.cat(blocks), snapshots


def make(data, method, k, seed, smoke=False):
    x, y = data
    ids, g = anchors(x, y, k, seed, method == "random")
    base = (x[ids] >= 0.35).float()
    mask, trace = (
        (base, [])
        if method != "distill"
        else refine(x, g, base, seed, 2 if smoke else 100, k == 1)
    )
    code = pack(mask, y[ids])
    images, labels = unpack(code)
    assert t.equal(images, mask) and t.equal(labels, y[ids])
    return code, dict(
        ids=ids.tolist(),
        changed=int((mask != base).sum()),
        initial_sha=sha(pack(base, y[ids])),
        snapshots=trace,
        group_n=[] if g is None else t.bincount(g).tolist(),
    )


def augment(x, g, which):
    if which == "none":
        return x
    z = warp(x, g, 1.2, 0.45)
    # Consume the same random variates in the shape-only control.
    b = (t.rand(len(z), 1, 1, 1, generator=g) - 0.5) * 1.1
    if which == "warp":
        return z
    assert which == "all"
    mix = t.where(b > 0, F.max_pool2d(z, 3, 1, 1), -F.max_pool2d(-z, 3, 1, 1))
    return z + (mix - z) * b.abs()


def net(w):
    layers = []
    for a, b in ((1, w), (w, 2 * w)):
        layers.extend(
            [
                nn.Conv2d(a, b, 3, padding=1, bias=False),
                nn.BatchNorm2d(b),
                nn.ReLU(),
                nn.MaxPool2d(2),
            ]
        )
    return nn.Sequential(*layers, nn.Flatten(), nn.Linear(18 * w, 10))


def statebytes(network):
    """Parameter, BN-statistic and counter tensors. No pickle or optimizer."""
    return b"".join(
        v.detach().cpu().contiguous().numpy().tobytes()
        for v in network.state_dict().values()
    )


@t.no_grad()
def predict(net, u):
    net.eval()
    pred = []
    for piece in u.split(500):
        logits = net(piece)
        assert t.isfinite(logits).all()
        pred.append(logits.argmax(1))
    return t.cat(pred)


def train(data, ev, seed, w, which, steps=STEPS, checkpoints=False):
    x, y = data
    ex, ey = ev
    t.manual_seed(seed + 123)
    g = t.Generator().manual_seed(seed + 7123)
    gaug = t.Generator().manual_seed(seed + 9123)
    model = net(w)
    initial = sha(statebytes(model))
    opt = t.optim.AdamW(model.parameters(), lr=0.004)
    sch = t.optim.lr_scheduler.CosineAnnealingLR(opt, steps, eta_min=0.00015)
    path = {}
    outputs = {}
    for j in range(steps):
        ix = t.randint(len(x), (BATCH,), generator=g)
        bx = augment(x[ix], gaug, which)
        model.train()
        opt.zero_grad(set_to_none=True)
        loss = F.cross_entropy(model(bx), y[ix])
        loss.backward()
        opt.step()
        sch.step()
        if j + 1 == steps or (checkpoints and j + 1 in TRACE):
            assert t.isfinite(loss)
            p = predict(model, ex)
            path[str(j + 1)] = int((p == ey).sum())
            outputs[str(j + 1)] = p.numpy().astype(np.uint8)
    raw = statebytes(model)
    params = sum(v.numel() for v in model.parameters())
    assert params == 18 * w * w + 195 * w + 10 and len(raw) == params * 4 + 24 * w + 16
    return (
        dict(
            initial=initial,
            correct=path[str(steps)],
            trajectory=path,
            params=params,
            weight_bytes=params * 4,
            state_bytes=len(raw),
            state_sha=sha(raw),
        ),
        outputs,
        model,
    )


# Appended verbatim to a verified one-per-digit program. No external data at inference.
DIRECT = b"""from scipy.ndimage import map_coordinates,gaussian_filter
m=1024
i,j=(n.mgrid[:12,:12]-5.5)[...,None]
r=n.random.default_rng(42).uniform(-1.2,1.2,(m,1,1,6))
r[0]=0
a,b,c,d,e,f=r.T
g=[5.5+i*(1+.18*a)+.25*b*j+.75*c,5.5+j*(1+.22*d)+(.36*f-.25*b)*i+.75*e]
def h(z):
 return gaussian_filter(z,(0,.6,.6)).reshape(-1,144)
w=h(n.vstack([map_coordinates(z,g,order=1,output='f',mode='grid-constant').transpose(2,0,1) for z in x]))
w/=n.linalg.norm(w,axis=1)[:,None]
def predict(u):
 q=h(u[:,2:26,2:26].reshape(-1,12,2,12,2).mean((2,4)).astype('f'))
 s=n.dot(q,w.T).reshape(-1,10,m)
 return n.sort(s)[:,:,-4:].sum(2).argmax(1)
"""


def direct(source, m, u, y):
    unpack(source)
    text = source + DIRECT.replace(b"m=1024", f"m={m}".encode())
    assert len(source) == 345 and len(text) <= 1024
    d = {}
    exec(compile(text, "inference.py", "exec"), d)
    bank = d["w"]
    assert bank.shape == (m * 10, 144) and np.isfinite(bank).all()
    assert np.allclose(np.linalg.norm(bank, axis=1), 1, atol=1e-5)
    # Verify the dot products for the first 64 cases against a separate backend.
    q = d["h"](u[:64, 2:26, 2:26].reshape(-1, 12, 2, 12, 2).mean((2, 4)).astype("f"))
    oracle = (t.from_numpy(q).double() @ t.from_numpy(bank).double().T).view(
        len(q), 10, m
    )
    votes = oracle.topk(min(4, m), dim=2).values.sum(2)
    p = np.concatenate(
        [d["predict"](u[i : i + 200]) for i in range(0, len(u), 200)]
    ).astype(np.uint8)
    assert (
        np.array_equal(p[: len(q)], votes.argmax(1).numpy())
        or (
            votes.max(1).values
            - votes[t.arange(len(q)), t.from_numpy(p[: len(q)]).long()]
        ).max()
        < 1e-4
    )
    return (
        dict(
            correct=int((p == y.numpy()).sum()),
            program_bytes=len(text),
            bank_bytes=bank.nbytes,
            program_sha=sha(text),
        ),
        p,
        text,
    )


def dump_preds(folder, name, preds):
    for key, p in preds.items():
        assert p.shape == (10000,) and p.dtype == np.uint8 and p.max() < 10
        (folder / f"{name}-{key}.u8").write_bytes(p.tobytes())


def filename(method, k, seed):
    return OUT / method / str(seed) / f"ipc{k}.py"


def saved(method, k, seed):
    p = filename(method, k, seed)
    b = p.read_bytes()
    meta = json.loads((p.parent / "observations.json").read_text())
    assert sha(b) == meta["rows"][str(k)]["data_sha"]
    return b


def one(task):
    rid, seed = task
    loc = OUT / rid / str(seed)
    loc.mkdir(exist_ok=True, parents=True)
    begin = now()
    t0 = time.monotonic()
    u, ey = read("test")
    ev = (preprocess(u), ey)
    rows = {}

    def score(ds, k, w, aug, trace, name):
        start = time.monotonic()
        stats, preds, model = train(ds, ev, seed, w, aug, checkpoints=trace)
        stats.update(student_seconds=time.monotonic() - start, width=w, aug=aug, ipc=k)
        dump_preds(loc, name, preds)
        # The public example is always the first seed, chosen before testing.
        if seed == SEEDS[0] and rid == "distill" and k == 1:
            (loc / "state.bin").write_bytes(statebytes(model))
        return stats

    if rid in ("random", "near", "distill"):
        raw, train_y = read("train")
        data = preprocess(raw), train_y
        for k in COUNTS:
            t1 = time.monotonic()
            src, details = make(data, rid, k, seed)
            details.update(
                prepare_seconds=time.monotonic() - t1,
                data_bytes=len(src),
                data_sha=sha(src),
            )
            if rid == "distill":
                assert details["initial_sha"] == sha(saved("near", k, seed))
            p = filename(rid, k, seed)
            p.write_bytes(src)
            # The learner receives only what was read back from the file.
            result = score(
                unpack(p.read_bytes()),
                k,
                BASE,
                "all",
                k == 1 and rid != "random",
                f"ipc{k}",
            )
            rows[str(k)] = {**details, **result}
            print(f"{rid} seed {seed} k {k} finished", file=sys.stderr, flush=True)
    elif rid in ("plain-near", "plain-distill", "warp-distill"):
        setting, method = rid.split("-")
        src = saved(method, 1, seed)
        result = score(
            unpack(src), 1, BASE, "none" if setting == "plain" else "warp", True, "ipc1"
        )
        rows["1"] = dict(data_sha=sha(src), data_bytes=len(src), **result)
    elif rid in ("width-one", "width-ten", "full"):
        if rid == "full":
            x, y = read("train")
            data = preprocess(x), y
            k = 0
            src = None
        else:
            k = 1 if rid == "width-one" else 10
            src = saved("distill", k, seed)
            data = unpack(src)
        for w in WIDTHS:
            if w == BASE and src is not None:
                rows[str(w)] = {"reuse": ["distill", str(k)]}
            else:
                result = score(data, k, w, "all", False, f"w{w}")
                rows[str(w)] = dict(
                    data_sha=sha(src) if src else DIGEST,
                    data_bytes=len(src) if src else 60000 * 785,
                    **result,
                )
    elif rid in ("match-near", "match-distill"):
        method = rid.split("-")[1]
        src = saved(method, 1, seed)
        for m in BANKS:
            start = time.monotonic()
            result, p, script = direct(src, m, u, ey)
            rows[str(m)] = dict(
                seconds=time.monotonic() - start, data_sha=sha(src), m=m, **result
            )
            dump_preds(loc, "m", {m: p})
            if m == max(BANKS):
                (loc / "predict.py").write_bytes(script)
    else:
        raise ValueError(rid)
    val = dict(
        id=rid,
        seed=seed,
        rows=rows,
        start=begin,
        elapsed=time.monotonic() - t0,
        source_sha256=sha(Path(__file__).read_bytes()),
    )
    write_json(loc / "observations.json", val)
    return val


def points(rid, obs):
    def at(r, j):
        row = r["rows"][str(j)]
        if "reuse" in row:
            other, k = row["reuse"]
            row = json.loads(
                (OUT / other / str(r["seed"]) / "observations.json").read_text()
            )["rows"][k]
        return row

    def mean(a):
        # Percentage from equal 10,000-image test sets.
        return sum(a) / (100 * len(obs))

    def curve(keys):
        return [[i, mean(at(r, i)["correct"] for r in obs)] for i in keys]

    out = {}
    if rid in ("random", "near", "distill"):
        out["1"] = {rid: [[at(obs[0], k)["data_bytes"], v] for k, v in curve(COUNTS)]}
    if rid in ("near", "distill", "plain-near", "plain-distill", "warp-distill"):
        out["2"] = {
            rid: [[j, mean(at(r, 1)["trajectory"][str(j)] for r in obs)] for j in TRACE]
        }
    if rid in ("width-one", "width-ten", "full"):
        out["3"] = {rid: curve(WIDTHS)}
        if rid == "full":
            out["4"] = {
                "state": [[w, at(obs[0], w)["state_bytes"]] for w in WIDTHS],
                "weights": [[w, at(obs[0], w)["weight_bytes"]] for w in WIDTHS],
            }
    if rid in ("match-near", "match-distill"):
        out["5"] = {rid: curve(BANKS)}
    return out


def measure(spec):
    rid = spec["id"]
    assert spec["params"]["seeds"] == SEEDS and spec["params"]["steps"] == (
        0 if rid.startswith("match-") else STEPS
    )
    assert spec["params"]["input_sha256"] == DIGEST
    p = spec["params"]
    if rid.startswith("match-"):
        assert p["views"] == BANKS and p["ipc"] == 1
    elif rid.startswith("width-") or rid == "full":
        assert p["widths"] == WIDTHS and p["aug"] == "all"
        assert p["ipc"] == {"width-one": 1, "width-ten": 10, "full": 0}[rid]
    else:
        assert p["width"] == BASE
        if rid in ("near", "distill", "random"):
            assert p["ipc"] == COUNTS and p["aug"] == "all"
        else:
            assert p["ipc"] == 1 and p["aug"] == (
                "warp" if rid.startswith("warp-") else "none"
            )
    begin = now()
    t0 = time.monotonic()
    with ProcessPoolExecutor(
        max_workers=WORKERS, mp_context=multiprocessing.get_context("spawn")
    ) as pool:
        obs = list(pool.map(one, [(rid, s) for s in SEEDS]))
    result = dict(
        id=rid,
        start=begin,
        seconds=time.monotonic() - t0,
        points=points(rid, obs),
        device="CPU",
        gpus=0,
        python=platform.python_version(),
        numpy=np.__version__,
        scipy=scipy.__version__,
        torch=str(t.__version__),
        machine=platform.machine(),
        system=platform.system(),
        workers=WORKERS,
        params=spec["params"],
    )
    assert {int(x) for x in result["points"]} == set(spec["figures"])
    write_json(OUT / rid / "run.json", result)
    return result


def smoke():
    x, y = read("train")
    ps = np.random.default_rng(20261229).permutation(60000)
    idx = ps[:5000]
    data = (preprocess(x[idx]), y[idx])
    for k in COUNTS:
        a, detail = make(data, "near", k, 99, True)
        b, changed = make(data, "distill", k, 99, True)
        assert sha(a) == changed["initial_sha"]
        assert detail["ids"] == changed["ids"]
        assert len(a) == len(b) == 120 + 225 * k
        assert sum(changed["group_n"]) == len(idx)
        if k == 1:
            direct(b, 1, x[ps[5000:5100]], y[ps[5000:5100]])
            direct(b, 1024, x[ps[5000:5100]], y[ps[5000:5100]])
            for w in WIDTHS:
                train(unpack(b), (data[0][:100], data[1][:100]), 12, w, "all", steps=3)
    print(
        "OK. Training-only grouping, encoding, support search, CNN widths and direct classifier."
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    g = parser.add_mutually_exclusive_group()
    g.add_argument("--all", action="store_true")
    g.add_argument("--smoke", action="store_true")
    g.add_argument("--demo", action="store_true")
    opts = parser.parse_args()
    check_data()
    if opts.smoke:
        smoke()
        return
    if opts.demo:
        b = (HERE / "dataset.py").read_bytes()
        u, y = read("test")
        stats, _, _ = train(unpack(b), (preprocess(u), y), SEEDS[0], BASE, "all")
        d, _, s = direct(b, max(BANKS), u, y)
        print(json.dumps(dict(cnn=stats, matching=d), indent=2))
        return
    if opts.all:
        if OUT.exists() and any(OUT.iterdir()):
            raise FileExistsError("Choose an empty MNIST_OUT directory")
        for spec in json.loads((HERE / "plan.json").read_text())["runs"]:
            print(json.dumps(measure(spec)), flush=True)
    else:
        print(json.dumps(measure(json.load(sys.stdin)), allow_nan=False))


if __name__ == "__main__":
    main()
