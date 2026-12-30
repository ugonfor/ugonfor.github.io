"""Part 2. Local, finite inputs. No network or model downloads.

Install torch and mpmath (also z3-solver in the driver environment).
    python run.py --out my-results.json
    python run.py --proof --out my-proof.json
    python run.py --python PATH_TO_OTHER_PYTHON --out comparison.json
Each --python adds one PyTorch environment. The driver also measures itself.
The output includes source hashes, raw returned values and solver queries.
"""
import argparse
import bisect
from datetime import datetime, timezone
from fractions import Fraction
import hashlib
import itertools
import json
import math
import os
from pathlib import Path
import platform
import struct
import subprocess
import sys
import time
import warnings

CODE = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
DTYPES = ("float16", "bfloat16", "float32", "float64")
GAPS = [v / 2 for v in range(49)] + [32., 36., 37., 38., 40.]
INPUTS = [v / 4 for v in range(-32, 33)]
FINE = [v / 64 for v in range(16*64, 18*64+1)]
PAIRS = list(itertools.combinations([16.6875+k/4 for k in range(8)], 2))
# Target position with the two tails paired first, fitted only on the gap-17 example.
MIDDLE = {"2.10.0", "2.11.0", "2.12.0", "2.13.0", "2.14.0"}
RUNS = []


def record(name, figures, f, *args):
    start = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    begin = time.perf_counter()
    data = f(*args)
    RUNS.append(dict(name=name, start=start, figures=figures, data=data,
                     seconds=round(time.perf_counter() - begin, 6)))


def require(condition, explanation):
    if not condition:
        raise AssertionError(explanation)


def scalar_proofs():
    import z3 as z
    fp, rn = z.Float32(), z.RNE()
    def val(x):
        return z.FPVal(x, fp)

    r, m = z.FPs("r m", fp)
    one, zero = val(1), val(0)
    d = z.fpAdd(rn, one, r)
    old = z.fpSub(rn, z.fpDiv(rn, one, d), one)
    safe = z.fpNeg(z.fpDiv(rn, r, d))
    # A model for a negative logit -m, target 0, with tail r.
    lost = z.fpSub(rn, z.fpAdd(rn, m, r), m)
    rows = []

    def query(label, conditions, expected, show=None):
        s = z.Solver()
        s.set(timeout=45000)
        s.add(*conditions)
        answer = str(s.check())
        require(answer == expected, (label, answer, s.reason_unknown()))
        rec = dict(query=label, result=answer, smt2=s.to_smt2())
        if show is not None:
            model = s.model()
            rec["witness"] = {}
            for key, expr in show.items():
                bits = model.eval(z.fpToIEEEBV(expr)).as_long()
                rec["witness"][key] = dict(hex=f"0x{bits:08x}",
                    value=struct.unpack(">f", bits.to_bytes(4, "big"))[0])
        rows.append(rec)

    # u is one already-rounded exponential. No assumptions about library exp.
    u = z.FP("u", fp)
    first = z.fpAdd(rn, z.fpAdd(rn, one, u), u)
    last = z.fpAdd(rn, one, z.fpAdd(rn, u, u))
    split = [u > val(2**-25), u <= val(2**-24)]
    query("order_split", [u > zero, u <= val(1), first == one, last > one],
          "sat", dict(u=u, first=first, last=last))
    query("order_split_fails_in_band", [*split,
          z.Or(first != one, last != val(1+2**-23))], "unsat")
    query("order_split_outside_band", [u > zero, u <= val(1), first == one,
          last > one, z.Not(z.And(*split))], "unsat")
    v = z.FP("v", fp)
    limit = val(2**-24)
    uv = z.fpAdd(rn, u, v)
    left = z.fpAdd(rn, z.fpAdd(rn, one, u), v)
    right = z.fpAdd(rn, one, uv)
    query("unequal_tail_rule_fails", [u > zero, u <= limit, v > zero, v <= limit,
          z.Or(left != one, z.Xor(right > one, uv > limit))], "unsat")
    # First find a failure without supplying a particular tail mass.
    band = [r >= val(2**-30), r <= val(2**-24)]
    query("target_zero", [*band, z.fpEQ(old, zero), safe < zero], "sat",
          dict(r=r, denominator=d, subtract=old, residual=safe))
    query("rounds_to_one", [*band, z.Not(z.fpEQ(d, one))], "unsat")
    # Use the previous lemma to avoid a large unconstrained division.
    query("stable_changes_or_loses_sign", [*band, z.fpEQ(d, one),
          z.Or(z.Not(z.fpEQ(safe, z.fpNeg(r))), z.Not(safe < zero))], "unsat")
    query("old_not_zero", [*band, z.fpEQ(d, one), z.Not(z.fpEQ(old, zero))], "unsat")
    # Strict bound. At half an ulp a tie can round upwards for odd m.
    region = [m >= val(16), m <= val(31), r >= val(2**-30)]
    query("binary_nonzero_below_half_ulp", [*region, r < val(2**-20),
          z.Not(z.fpEQ(lost, zero))], "unsat")
    query("binary_tie_survives", [*region, r == val(2**-20), lost > zero],
          "sat", dict(m=m, r=r, difference=lost))
    return dict(z3=z.get_version_string(), mode="binary32 RNE", queries=rows)


def half_verification():
    # Every positive binary16 value through 1, including the subnormals.
    # 0..2 is sufficient to round all magnitudes in both expressions.
    def decode(bits):
        exponent, fraction = divmod(bits, 1024)
        return (Fraction(fraction, 2**24) if exponent == 0 else
                Fraction(1024 + fraction, 2**(25-exponent)))
    values = [decode(i) for i in range(0x4001)]
    require(all(v == Fraction.from_float(struct.unpack(">e", i.to_bytes(2, "big"))[0])
                for i, v in enumerate(values)), "decode mismatch")

    def rn(x):
        i = bisect.bisect_left(values, x)
        if values[i] == x:
            return x
        require(i > 0, "out of range")
        # Round to nearest, ties to even. The low bit is the significand parity.
        midpoint_twice = values[i-1] + values[i]
        if 2*x < midpoint_twice or (2*x == midpoint_twice and i % 2):
            i -= 1
        return values[i]

    worst = {"subtract": (Fraction(-1), 0), "residual": (Fraction(-1), 0)}
    zeros = dict(subtract=0, residual=0)
    bins = []
    for bits in range(1, 0x3c01):
        r = values[bits]
        denominator = rn(1 + r)
        exact = r / (1 + r)
        magnitudes = dict(subtract=rn(1 - rn(1 / denominator)), residual=rn(r / denominator))
        if (bits - 1) % 1024 == 0:
            bins.append(dict(first=bits, last=bits+1023, subtract=0, residual=0))
        for k, magnitude in magnitudes.items():
            if magnitude == 0:
                zeros[k] += 1
                bins[-1][k] += 1
            rel = abs(magnitude-exact) / exact
            if rel > worst[k][0]:
                worst[k] = (rel, bits)
        require((magnitudes["subtract"] == 0) == (r <= Fraction(1, 2048)), bits)
        require(magnitudes["residual"] > 0, bits)
        require(abs(magnitudes["residual"] - exact) <= exact / 1024, bits)
    return dict(first=1, last=0x3c00, count=0x3c00, zeros=zeros, bins=bins,
                worst={k: dict(relative=str(rel), decimal=float(rel), bits=bits,
                               tail=float(values[bits])) for k, (rel, bits) in worst.items()})


def f32(a):
    return struct.unpack(">f", struct.pack(">f", a))[0]


def grid():
    return list(itertools.product([v/4 for v in range(-4,5)], repeat=3))


def shifted_finite():
    n = 0
    for row in grid():
        for c in range(-4,5):
            shifted = [f32(x+c) for x in row]
            require(all(y == x+c for x, y in zip(row, shifted)), (row, c))
            require([f32(x-max(row)) for x in row] ==
                    [f32(y-max(shifted)) for y in shifted], (row, c))
            n += 1
    return dict(count=n, rows=len(grid()), shifts=list(range(-4,5)), mismatches=0)


def proof():
    record("Z3 · FP32 RNE", [2,5], scalar_proofs)
    record("Binary16 · exact rational enumeration", [2], half_verification)
    record("FP32 · centered differences", [4], shifted_finite)
    return RUNS

def certify_reference(fine, pairs):
    """Exact rational enclosures for the two three-class panels.

    d >= 0. Bound exp(d) by partial sum and a geometric bound on the
    remaining positive terms. Invert. For t < 1 use alternating bounds
    for log1p(t). Strict midpoint comparisons avoid any tie convention
    for the claimed reference rounding. This is not a library certificate.
    """
    from functools import lru_cache
    R = Fraction
    N = 84

    @lru_cache(None)
    def bound(d):
        x = R(d)
        require(16 <= x <= 19, d)
        term = partial = R(1)
        for j in range(1, N+1):
            term *= x / j
            partial += term
        remainder = term*x/(N+1) / (1 - x/(N+2))
        return 1/(partial+remainder), 1/partial

    def single(bits):
        return R(struct.unpack(">f",struct.pack(">I",bits))[0])

    def cell(value, lo, hi, width):
        if width == 32:
            bits = struct.unpack(">I", struct.pack(">f",value))[0]
            prev,mid,nxt = single(bits-1), single(bits), single(bits+1)
        else:
            prev = R(math.nextafter(value, -math.inf))
            nxt = R(math.nextafter(value, math.inf))
            mid = R(value)
        require((prev+mid)/2 < lo <= hi < (mid+nxt)/2, ("rounding cell", value))
        if width == 32:
            return bits

    def log_bounds(t):
        require(0 < t < 1, "log series domain")
        lower = t-t**2/2+t**3/3-t**4/4
        return lower,lower+t**5/5

    threshold = R(1,2**24)
    # RN(1+RN(u+v)) = 1 iff u+v is <= the upper midpoint of 2^-24.
    upper = threshold + R(1,2**48)
    cases = []
    for row in fine+pairs:
        a,b = row["gaps"] if "gaps" in row else (row["gap"],row["gap"])
        a0,a1 = bound(a)
        b0,b1 = bound(b)
        u = cell(f32(float(a0)),a0,a1,32)
        v = cell(f32(float(b0)),b0,b1,32)
        lo,hi = a0+b0, a1+b1
        cell(row["loss"],log_bounds(lo)[0],log_bounds(hi)[1],64)
        cell(-row["target"],lo/(1+lo),hi/(1+hi),64)
        if "gap" in row:
            require(R(row["u"]) == single(u), a)
            zero = row["first"] == 1, row["last"] == 1
        else:
            zero = True, not row["split"]
        cases.append((u,v,zero,a,b))

    def violation(radius):
        for u,v,zero,a,b in cases:
            # Both decisions are monotone in each positive term.
            for k in (-radius,radius):
                p,q = single(u+k), single(v+k)
                flags = max(p,q) <= threshold, p+q <= upper
                if flags != zero:
                    return dict(gaps=[a,b], steps=k, expected=zero, actual=flags)
        return None

    require(violation(1) is None, "not robust to an adjacent FP32 value")
    low,high = 1,2
    while violation(high) is None:
        low,high = high,high*2
        require(high < 2**22,"search within positive normal codes")
    while high-low > 1:
        mid = (low+high)//2
        if violation(mid) is None:
            low = mid
        else:
            high = mid
    return dict(rows=len(cases), taylor_degree=N, fp64_cells=2*len(cases),
                fp32_exp_cells=bound.cache_info().currsize, radius_in_fp32_steps=low,
                first_failure=violation(high))


def refs():
    import mpmath as mp
    mp.mp.dps = 100
    ce, binary, soft = [], [], []
    for gap in GAPS:
        u = mp.exp(-mp.mpf(gap))
        r = 2*u
        ce.append([float(mp.log1p(r)), float(-r/(1+r)), float(u/(1+r))])
        binary.append([float(mp.log1p(u)), float(-u/(1+u))])
    for x in INPUTS:
        u = mp.exp(mp.mpf(x))
        soft.append([float(mp.log1p(u)), float(u/(1+u))])
    fine = []
    for gap in FINE:
        u = mp.exp(-mp.mpf(gap))
        v = f32(float(u))
        fine.append(dict(gap=gap, loss=float(mp.log1p(2*u)), target=float(-2*u/(1+2*u)),
                         u=v, first=f32(f32(1+v)+v), last=f32(1+f32(v+v))))
    pairs = []
    for a,b in PAIRS:
        u,v = mp.exp(-mp.mpf(a)),mp.exp(-mp.mpf(b))
        small = f32(f32(float(u))+f32(float(v)))
        pairs.append(dict(gaps=[a,b], rounded_sum=small, loss=float(mp.log1p(u+v)),
                          target=float(-(u+v)/(1+u+v)), split=small > 2**-24))
    return dict(pairs=pairs, fine=fine, mpmath=mp.__version__, dps=mp.mp.dps, ce=ce, binary=binary,
                softplus=soft, gaps=GAPS, inputs=INPUTS)


def cpu_list(t):
    return t.detach().cpu().double().tolist()


def derivative(loss, x):
    # Ones as cotangents, no batch averaging and no low-precision scalar loss sum.
    return torch.autograd.grad(loss, x, grad_outputs=torch.ones_like(loss))[0]


def ce_one(dev, dtype, gap, path, reduction="mean", prob=False):
    x = torch.tensor([[gap/2, -gap/2, -gap/2]], device=dev, dtype=dtype, requires_grad=True)
    t = (torch.tensor([[1., 0., 0.]], device=dev, dtype=dtype) if prob else
         torch.tensor([0], device=dev))
    kw = dict(reduction=reduction)
    if path == "CE":
        loss = F.cross_entropy(x, t, **kw)
    elif path == "log_softmax":
        loss = -F.log_softmax(x, dim=1)[:, 0].mean()
    elif path == "tail":
        # A second implementation on the device, independent of the reference.
        loss = torch.log1p(torch.exp(x[:, 1:] - x[:, :1]).sum(dim=1)).mean()
    else:
        w = torch.eye(3, device=dev, dtype=dtype)
        opts = torch.nn.LinearCrossEntropyOptions() if path == "chunked" else None
        loss = F.linear_cross_entropy(x, w, t, options=opts, **kw)
    fn = type(loss.grad_fn).__name__
    g = cpu_list(derivative(loss, x))[0]
    return dict(loss=loss.item(), gradient=g, grad_sum=math.fsum(g), grad_fn=fn,
                output_dtype=str(loss.dtype).split(".")[-1], chunk_dispatch="chunked" in fn)


def ce_tests(dev, dtype):
    paths = ["CE", "log_softmax", "tail"]
    if hasattr(F, "linear_cross_entropy"):
        paths.append("LCE")
        if hasattr(torch.nn, "LinearCrossEntropyOptions"):
            paths.append("chunked")
    rows = []
    for gap in (2., 15., 18., 40.):
        for path in paths:
            variants = [("mean", False)]
            if path == "chunked" and dtype == torch.float32:
                variants += [("none", False), ("mean", True)]
            for reduction, prob in variants:
                rec = dict(gap=gap, path=path, reduction=reduction,
                           target="probability" if prob else "index")
                with warnings.catch_warnings(record=True) as log:
                    warnings.simplefilter("always")
                    try:
                        rec.update(ce_one(dev, dtype, gap, path, reduction, prob))
                    except (NotImplementedError, RuntimeError, TypeError, ValueError) as err:
                        rec["error"] = str(err).splitlines()[0][:300]
                    rec["warnings"] = [str(w.message).splitlines()[0][:300] for w in log]
                rows.append(rec)
    return rows


def ce_grid(dev, dtype):
    x = torch.tensor([[d/2, -d/2, -d/2] for d in GAPS],
                     dtype=dtype, device=dev, requires_grad=True)
    t = torch.zeros(len(GAPS), dtype=torch.long, device=dev)
    loss = F.cross_entropy(x, t, reduction="none")
    g = derivative(loss, x)
    return dict(loss=cpu_list(loss), grad=cpu_list(g))


def exponential(dev):
    gaps = sorted(set(FINE + [x for pair in PAIRS for x in pair]))
    arg = torch.tensor(gaps, dtype=torch.float32, device=dev)
    return dict(gaps=gaps, exp=cpu_list(torch.exp(-arg)))


def permutations(dev):
    # Use each target column once at each gap. No input rounding at any of these gaps.
    rows = [[gap/2 if j == i else -gap/2 for j in range(3)]
            for gap in FINE for i in range(3)]
    x = torch.tensor(rows, dtype=torch.float32, device=dev, requires_grad=True)
    t = torch.tensor([0, 1, 2]*len(FINE), device=dev)
    order = torch.tensor([[0,1,2],[1,0,2],[2,0,1]]*len(FINE), device=dev)
    # Gathered order is [target, other, other] for comparing derivatives.
    ordered = x.gather(1, order)
    loss = F.cross_entropy(x, t, reduction="none")
    tail = torch.log1p(torch.exp(ordered[:,1:]-ordered[:,:1]).sum(1))
    def read(y):
        g = derivative(y, x).gather(1, order)
        return dict(loss=cpu_list(y.view(-1,3)), gradients=cpu_list(g.view(-1,3,3)))
    out = dict(ce=read(loss), residual=read(tail))
    lo = FINE.index(17.)*3
    controls = []
    for j in range(3):
        q = x[lo+j:lo+j+1].detach().clone().requires_grad_(True)
        l = F.cross_entropy(q, t[lo+j:lo+j+1])
        controls.append(dict(row=cpu_list(q)[0], target=j, loss=l.item(),
                             gradient=cpu_list(derivative(l,q))[0]))
    out["one_row"] = controls
    return out


def unequal(dev):
    # Transfer the hypothesis to *different* gaps in the same three-class shape.
    rows = [list(p) for a,b in PAIRS for p in itertools.permutations((0.,-a,-b))]
    labels = [p.index(0.) for p in rows]
    x = torch.tensor(rows, device=dev, dtype=torch.float32, requires_grad=True)
    t = torch.tensor(labels, device=dev)
    loss = F.cross_entropy(x, t, reduction="none")
    g = derivative(loss, x).gather(1, t[:, None]).view(-1)
    column = 1 if dev == "mps" and str(torch.__version__) in MIDDLE else 2
    return dict(predicted_column=column, labels=labels, loss=cpu_list(loss), target=cpu_list(g))


def uniform(dev):
    results = []
    for n in (2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096):
        x = torch.zeros((1,n), dtype=torch.float32, device=dev, requires_grad=True)
        q = F.softmax(x.detach(), dim=1)
        require(bool((q.cpu() == 1/n).all()), "teacher is not exactly uniform")
        loss = F.cross_entropy(x, q)
        grad = derivative(loss,x).cpu()
        results.append(dict(classes=n, q=1/n, max_abs_grad=float(grad.abs().max()),
                            nonzero=int((grad != 0).sum())))
    return results


def binary_tests(dev, dtype):
    # Two mirrored examples, starting at zero margin. Both hard labels are exact.
    x = torch.tensor([[d, -d] for d in GAPS], dtype=dtype, device=dev, requires_grad=True)
    t = torch.tensor([[1., 0.]]*len(GAPS), dtype=dtype, device=dev)
    loss = F.binary_cross_entropy_with_logits(x, t, reduction="none")
    sp = F.softplus((1-2*t)*x)
    composed = (1-t)*x - F.logsigmoid(x)
    return dict(loss=cpu_list(loss), grad=cpu_list(derivative(loss, x)),
                softplus=cpu_list(sp), sp_grad=cpu_list(derivative(sp, x)),
                composed=cpu_list(composed), log_sigmoid=cpu_list(F.logsigmoid(x)))


def soft_tests(dev, dtype):
    x = torch.tensor(INPUTS, dtype=dtype, device=dev, requires_grad=True)
    y = F.softplus(x)
    branch = F.softplus(x, beta=1., threshold=2.)
    return dict(loss=cpu_list(y), grad=cpu_list(derivative(y, x)),
                threshold2=cpu_list(branch), threshold2_grad=cpu_list(derivative(branch, x)))


def translate(dev):
    def measure(row):
        x = row.detach().requires_grad_(True)
        t = torch.zeros(len(x), dtype=torch.long, device=dev)
        loss = F.cross_entropy(x, t, reduction="none")
        return loss.detach().cpu(), derivative(loss, x).cpu()
    base = torch.tensor(grid(), device=dev, dtype=torch.float32)
    loss, grad = measure(base)
    rows = []
    for c in range(-4,5):
        y = base + c
        l, g = measure(y)
        rows.append(dict(shift=c, count=len(base), loss_changes=int((l != loss).sum()),
                         gradient_changes=int((g != grad).any(dim=1).sum()),
                         max_loss_diff=float((l-loss).abs().max()),
                         max_gradient_diff=float((g-grad).abs().max())))
    controls = []
    for c, store in [(0, "float32"), (8, "float32"), (16, "float32"),
                     (16, "bfloat16"), (2**20, "float32")]:
        y = torch.tensor([[1/32, 0.]], device=dev, dtype=torch.float32)
        y = (y + c).to(getattr(torch, store)).float()
        l, g = measure(y)
        a, b = cpu_list(y)[0]
        controls.append(dict(shift=c, store=store, row=[a,b], gap=a-b,
                             loss=l.item(), grad=cpu_list(g)[0], grad_sum=math.fsum(cpu_list(g)[0])))
    return dict(grid=rows, controls=controls)


def distill(dev, dtype):
    # Real probability targets are rounded on the device. The rounded target q
    # contributes sum(q) * p - q to the exact derivative, not necessarily 0.
    import mpmath as mp
    mp.mp.dps = 100
    rows = [[0.,0.,0.], [1.,0.,-1.], [9.,-9.,-9.], [0.,1.,2.], [2.,1.,0.]]
    x = torch.tensor(rows, dtype=dtype, device=dev, requires_grad=True)
    q = F.softmax(x.detach(), dim=1)
    loss = F.cross_entropy(x, q, reduction="none")
    gs = cpu_list(derivative(loss,x))
    out = []
    for row, target, g in zip(rows, cpu_list(q), gs):
        p = [mp.exp(v-max(row)) for v in row]
        norm = mp.fsum(p)
        mass = mp.fsum(target)
        model = [float(mass * (pi/norm) - qi) for pi,qi in zip(p,target)]
        if len(set(row)) == 1 and len(set(target)) == 1:
            model = [0.,0.,0.]  # The symbolic result is exact even if 1/3 rounds.
        out.append(dict(row=row, target=target, grad=g, reference=model,
                        target_mass_error=float(mass-1),
                        max_absolute_error=max(abs(a-b) for a,b in zip(g,model))))
    return out

def measure():
    global torch, F
    import torch
    from torch.nn import functional as F
    torch.set_num_threads(2)
    devices = ["cpu"]
    if torch.backends.mps.is_available():
        devices.append("mps")
    if torch.cuda.is_available():
        devices.append("cuda")
    env = dict(torch=str(torch.__version__), commit=torch.version.git_version,
               platform=platform.platform(), python=platform.python_version(),
               devices=devices, mps_built=torch.backends.mps.is_built(), cuda=torch.version.cuda,
               cuda_available=torch.cuda.is_available(), mps_available=torch.backends.mps.is_available(),
               threads=torch.get_num_threads(), linear_ce=hasattr(F,"linear_cross_entropy"),
               options=hasattr(torch.nn,"LinearCrossEntropyOptions"),
               flags={k:os.environ.get(k) for k in ["PYTORCH_ENABLE_MPS_FALLBACK",
                      "PYTORCH_MPS_FAST_MATH", "PYTORCH_MPS_PREFER_METAL"]},
               dtype={k:dict(eps=torch.finfo(getattr(torch,k)).eps,
                             tiny=torch.finfo(getattr(torch,k)).tiny) for k in DTYPES},
               config=torch.__config__.show())
    if sys.platform == "darwin":
        env["chip"] = subprocess.check_output(["sysctl", "-n", "machdep.cpu.brand_string"],
                                              text=True).strip()
        env["model"] = subprocess.check_output(["sysctl", "-n", "hw.model"], text=True).strip()
    for dev in devices:
        version = env["torch"]
        for kind in DTYPES:
            if dev == "mps" and kind == "float64":
                continue  # No native MPS double tensors on this host.
            dtype = getattr(torch, kind)
            for name,figs,fn in [("single", [3], ce_tests), ("grid", [3], ce_grid),
                                 ("binary", [5], binary_tests), ("softplus", [6], soft_tests),
                                 ("teacher", [7], distill)]:
                record(f"{version} · {dev} · {kind} · {name}", figs, fn, dev, dtype)
        record(f"{version} · {dev} · float32 · order", [1,2], permutations, dev)
        record(f"{version} · {dev} · float32 · exp", [2], exponential, dev)
        record(f"{version} · {dev} · float32 · unequal", [2], unequal, dev)
        record(f"{version} · {dev} · float32 · uniform", [7], uniform, dev)
        record(f"{version} · {dev} · float32 · shift", [4], translate, dev)
    return dict(environment=env, records=RUNS, code_sha256=CODE)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--python", action="append", default=[])
    parser.add_argument("--out", default="results.json")
    parser.add_argument("--proof", action="store_true")
    parser.add_argument("--measure", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.measure:
        print(json.dumps(measure(), allow_nan=False))
        return
    data = dict(code_sha256=CODE, records=[], environments=[], schema=1)
    if not args.proof:
        data["reference"] = refs()
        record("Rational bounds · exp and log", [2], certify_reference,
               data["reference"]["fine"], data["reference"]["pairs"])
        for python in [*args.python,sys.executable]:
            p = subprocess.run([python, "-IB", str(Path(__file__).resolve()), "--measure"],
                               text=True, stdout=subprocess.PIPE, check=True,
                               env={**os.environ, "PYTORCH_ENABLE_MPS_FALLBACK":"0"})
            sample = json.loads(p.stdout)
            require(sample["code_sha256"] == CODE, "source changed")
            env = sample["environment"]
            print(env["torch"], env["devices"], len(sample["records"]), flush=True)
            data["environments"].append(env)
            data["records"].extend(sample["records"])
    data["records"].extend(proof())
    Path(args.out).write_text(json.dumps(data, allow_nan=False, ensure_ascii=False,
                              separators=(",", ":")) + "\n", encoding="utf-8")
    print(len(data["records"]), "records saved to", args.out)


if __name__ == "__main__":
    main()
