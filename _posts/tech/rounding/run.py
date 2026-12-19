"""How a BF16 cast changes cross-entropy and its gradients.

Use a fresh directory. The SMT-only command needs Python and z3-solver==5.5.0.0.
    python run.py proof

For the measurements I used Python 3.14.2 on Apple silicon, CPU only.
    python -m pip install torch==2.16.0 numpy==2.5.5 transformers==4.57.6 tokenizers==0.22.2 safetensors==0.8.0 z3-solver==5.5.0.0
    python run.py all
This downloads Tiny Shakespeare and eight public Pythia-70M weight snapshots
(about 2.3 GB) using curl. Allow 3 GB for saved weights and optimizer states.
Use 'small' or 'public' to rerun just one part. The 'bounds' command runs
the two SMT suites and only the direction experiments for Figure 5. Check
GradientAngle.lean separately with Lean and mathlib v4.24.0.
Use 'bundle' to assemble saved records into results.json. Timings and SAT
witnesses can vary. CSV files are written in the checkpoints directory.
Rows within a checkpoint are repeated measurements, not independent runs.
"""
import argparse
import csv
import hashlib
import json
import math
import platform
import struct
import subprocess
import time
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from fractions import Fraction

import z3 as z

if not __debug__:
    raise RuntimeError('Run without -O to keep the numerical checks enabled.')

def utc():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# Verify Lm
FP32, B, R = z.Float32(), z.FPSort(8,8), z.RNE()

def f(value):
    return z.FPVal(value,FP32)

def b(value):
    return z.fpToFP(R,value,B)

def number(expr):
    bits=z.simplify(z.fpToIEEEBV(z.fpToFP(R,expr,FP32))).as_long()
    return struct.unpack(">f",struct.pack(">I",bits))[0]

def query(label,constraints,expected,outputs=None):
    s=z.Solver()
    s.set(timeout=60000)
    s.add(*constraints)
    status=s.check()
    if status != expected:
        raise RuntimeError(label, status, s.reason_unknown() if status==z.unknown else s.model())
    row=dict(test=label,status=str(status))
    if status==z.sat:
        row.update({k:number(s.model().eval(v)) for k,v in outputs.items()})
    print(row,flush=True)
    return row

def verify(pair):
    x,y=z.FPs("x y",FP32)
    diff=z.fpSub(R,x,y)
    centered=z.fpSub(R,y,x)
    same=z.fpEQ(b(x),b(y))
    # Search a wide family of FP32 pairs, without specifying the answer.
    # The lower bound on the gap rules out subnormal, nearly equal examples.
    domain=[y>=f(-32),x<=f(32),x>y,diff>=f(2**-24)]
    witness={"x":x,"y":y,"gap":diff,"bf_x":b(x),"bf_y":b(y),"centered_y":b(centered)}
    output=[query("unshifted tie, centered strict",
                  [*domain,x<=f(8),y>=f(1),diff>=f(1/128),same,b(centered)<b(f(0))],
                  z.sat,witness)]
    output.append(query("raw order reversal",[*domain,b(x)<b(y)],z.unsat))
    output.append(query("raw tie above 1/8",[*domain,diff>f(1/8),same],z.unsat))
    output.append(query("centered order failure",[*domain,z.Not(b(centered)<b(f(0)))],z.unsat))
    output.append(query("trained pair",[*domain,z.fpEQ(x,f(pair[0])),z.fpEQ(y,f(pair[1])),
                                        same,b(centered)<b(f(0))],z.sat,witness))
    # The same translation also changes the rounded gap without a tie.
    a=z.fpToFP(R,b(x),FP32)
    d=z.fpToFP(R,b(y),FP32)
    output.append(query("gap change without a tie",
                         [*domain,x<=f(8),y>=f(1),diff>=f(1/128),a>d,
                          z.Not(z.fpEQ(z.fpSub(R,d,a),z.fpToFP(R,b(centered),FP32)))],
                         z.sat,witness))
    # Verify the bit-level monitor for any FP32 word in [-32,32].
    u=z.BitVec("word",32)
    v=z.fpBVToFP(u,FP32)
    pred=z.Extract(31,16,u+0x7fff+(z.LShR(u,16)&1))
    output.append(query("rounding rule differs from BF16",
                         [v>=f(-32),v<=f(32),pred!=z.fpToIEEEBV(b(v))],z.unsat))
    # Re-check the guarantee when the observed common logit offset grows.
    wide=[y>=f(-2048),x<=f(2048),x>y,diff>=f(2**-24)]
    output.append(query("old 1/8 bound in larger domain",
                        [*wide,diff>f(1/8),same],z.sat,witness))
    output.append(query("raw tie above 8",[*wide,diff>f(8),same],z.unsat))
    output.append(query("wide centered order failure",
                        [*wide,z.Not(b(centered)<b(f(0)))],z.unsat))
    output.append(query("wide raw order reversal",[*wide,b(x)<b(y)],z.unsat))
    output.append(query("wide rounding rule differs from BF16",
                        [v>=f(-2048),v<=f(2048),pred!=z.fpToIEEEBV(b(v))],z.unsat))
    output.append(query("Pythia top pair, step 143000, block 0, position 2",
                        [*wide,z.fpEQ(x,f(1075.02099609375)),z.fpEQ(y,f(1074.1337890625)),
                         same,b(centered)<=b(f(-1/32))],z.sat,witness))
    return output


# Certificate
def certify_proof():
    start,t0=utc(),time.perf_counter()
    results=verify([2.715240001678467,2.7118093967437744])
    # CE_i(v) = L(v)-v_i. Under an unshifted tie, the difference between
    # the two labels' loss changes is precisely the centered gap.
    ca,cb,u,d=z.Reals("normalizer_a normalizer_b tied_logit centered_gap")
    loss1=(ca-u)-cb
    loss2=(ca-u)-(cb+d)
    results.append(query("both loss changes smaller than 1/64",
                  [d>=z.Q(1,32), z.Abs(loss1)<z.Q(1,64),z.Abs(loss2)<z.Q(1,64)],z.unsat))
    rec=dict(start=start,seconds=time.perf_counter()-t0,queries=results,z3=z.get_version_string())
    Path("checkpoints/proof.json").write_text(json.dumps(rec))


# The real-valued implications of these finite-precision contracts are proved
# separately in GradientAngle.lean. No exp/log is approximated in the SMT model.
POWERS = tuple(2.**i for i in range(-8,12))

def angle_proof():
    start,t0=utc(),time.perf_counter()
    x,y,m=z.FPs("x y m",FP32)
    def store(u):
        return z.fpToFP(R,b(u),FP32)
    def subhi(u,v):
        return z.fpSub(z.RTP(),u,v)
    def too_far(u,v,d):
        return z.Or(subhi(u,v)>d,subhi(v,u)>d)
    results=[]
    # Directed-up subtraction encloses the actual real-valued difference.
    for L in POWERS:
        results.append(query(f"cast error above {L:g}/512 on [-{L:g}, {L:g}]",
            [x>=f(-L),x<=f(L),too_far(store(x),x,f(L/512))],z.unsat))
    results.append(query("attain the 1/16 error at range 32",
        [x>=f(-32),x<=f(32),z.fpSub(z.RTN(),x,store(x))>=f(1/16)],z.sat,
        {"x":x,"stored":store(x)}))
    hi,lo,near=subhi(x,m),z.fpSub(z.RTN(),x,m),z.fpSub(R,x,m)
    dom=[x>=f(-2048),x<=m,m<=f(2048)]
    results.append(query("center subtraction brackets wider than 2^-12",
        [*dom,subhi(hi,lo)>f(2**-12)],z.unsat))
    results.append(query("center subtraction outside directed brackets",
        [*dom,z.Or(near<lo,near>hi)],z.unsat))
    results.append(query("center subtraction outside [-4096, 0]",
        [*dom,z.Or(near<f(-4096),near>f(0))],z.unsat))
    results.append(query("BF16 reverses competitor order",
        [x>=f(-4096),x<=y,y<=f(4096),b(x)>b(y)],z.unsat))
    # Rounding down the permitted error makes this a conservative test.
    floor=f(2**-134)
    assert number(floor)==2**-134
    tol=z.fpMax(floor,z.fpMul(z.RTN(),z.fpAbs(x),f(1/256)))
    results.append(query("return cast exceeds max(abs(x)/256, 2^-134)",
        [z.fpAbs(x)<=f(2),too_far(store(x),x,tol)],z.unsat))
    # These particular gaps are exact differences, even after storage.
    a,c,d,e=map(f,(16+3/16,16,7/32,0))
    raw=(store(a),store(c),store(d),store(e))
    centered=(store(z.fpSub(R,a,a)),store(z.fpSub(R,c,a)),
              store(z.fpSub(R,d,d)),store(z.fpSub(R,e,d)))
    expected=(16.25,16,7/32,0,0,-3/16,0,-7/32)
    results.append(query("binary counterexample differs from the stated logits",
        [z.Or(*[z.Not(z.fpEQ(ob,f(val))) for ob,val in zip(raw+centered,expected)])],z.unsat))
    # Exact FP32 midpoint and successor in the three-class lower bound.
    triple=(16.25,16.0625+2**-19,16.0625)
    assert all(number(f(u))==u for u in triple)
    results.append(query("three-class boundary witness differs from stated logits",
        [z.Or(*[z.Not(z.fpEQ(store(f(u)),f(v))) for u,v in zip(triple,(16.25,16.125,16))])],
        z.unsat))
    rec=dict(start=start,seconds=time.perf_counter()-t0,queries=results,z3=z.get_version_string())
    Path("checkpoints/angle-proof.json").write_text(json.dumps(rec))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("part",choices=["proof","bounds","small","public","all","bundle","offset"],default="proof",nargs="?")
    args=parser.parse_args()
    Path("checkpoints").mkdir(exist_ok=True)
    if args.part in ("proof","all","bounds"):
        certify_proof()
        angle_proof()
    if args.part=="proof":
        raise SystemExit(0)

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F


# Lm Experiment
torch.set_num_threads(2)
torch.use_deterministic_algorithms(True)
WIDTH, HEADS, DEPTH, LEN, VOCAB = 128, 4, 3, 64, 65
BATCH = 16
STEPS = 2000
CHECKS = [0, 1, 5, 10, 25, 50, 100, 200, 300, 400, 500, 750, 1000, 1250, 1500, 1750, 2000]
SEEDS = [0, 1, 2]
ARMS = ["raw", "centered", "float"]
MODES = ["float", "raw", "centered", "offset"]
NVAL = 128
LR = 0.001

def dataset():
    data = Path("input.txt").read_bytes()
    assert hashlib.sha256(data).hexdigest() == "86c4e6aa9db7c042ec79f339dcb96d42b0075e16b8fc2e86bf0ca57e2dc565ed"
    chars = sorted(set(data))
    assert len(chars) == VOCAB
    ids = {v:i for i,v in enumerate(chars)}
    a = torch.tensor([ids[v] for v in data])
    split = len(a) * 9 // 10
    starts = torch.linspace(split, len(a)-LEN-1, NVAL).long()
    assert int(starts.diff().min()) > LEN
    return a[:split], a[starts[:,None]+torch.arange(LEN+1)], a[split:]

class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.ln = nn.LayerNorm(WIDTH)
        self.qkv = nn.Linear(WIDTH,3*WIDTH)
        self.out = nn.Linear(WIDTH,WIDTH)
        self.ff = nn.Sequential(nn.LayerNorm(WIDTH),nn.Linear(WIDTH,4*WIDTH),
                                nn.GELU(),nn.Linear(4*WIDTH,WIDTH))

    def forward(self, x):
        n,t,c = x.shape
        q,k,v = self.qkv(self.ln(x)).view(n,t,3,HEADS,c//HEADS).permute(2,0,3,1,4)
        a = F.scaled_dot_product_attention(q,k,v,is_causal=True)
        x = x + self.out(a.transpose(1,2).reshape(n,t,c))
        return x + self.ff(x)

class Model(nn.Module):
    def __init__(self):
        super().__init__()
        self.tokens = nn.Embedding(VOCAB,WIDTH)
        self.positions = nn.Parameter(torch.empty(LEN,WIDTH))
        self.body = nn.Sequential(*(Block() for _ in range(DEPTH)),nn.LayerNorm(WIDTH))
        self.head = nn.Linear(WIDTH,VOCAB,bias=False)
        self.apply(self.initialize)
        nn.init.normal_(self.positions,std=.02)

    @staticmethod
    def initialize(m):
        if isinstance(m,(nn.Linear,nn.Embedding)):
            nn.init.normal_(m.weight,std=.02)
            if getattr(m,"bias",None) is not None:
                nn.init.zeros_(m.bias)

    def forward(self,x):
        h = self.body(self.tokens(x) + self.positions[:x.shape[1]])
        return self.head(h)

def bf(z):
    return z.bfloat16().float()

def interface(z, mode):
    if mode == "float":
        return z
    if mode == "raw":
        return bf(z)
    if mode == "centered":
        return bf(z - z.detach().amax(-1, keepdim=True))
    if mode == "offset":
        return bf(z + 16.0)
    raise ValueError(mode)

def batch_loss(z,y):
    return F.cross_entropy(z.reshape(-1,VOCAB),y.flatten())

def minibatches(train,seed):
    g = torch.Generator().manual_seed(12000+seed)
    starts = torch.randint(len(train)-LEN,(STEPS,BATCH),generator=g)
    for start in starts:
        a = train[start[:,None] + torch.arange(LEN+1)]
        yield a[:,:-1], a[:,1:]

def setup(seed):
    torch.manual_seed(seed)
    m=Model()
    opt=torch.optim.AdamW(m.parameters(),lr=LR, betas=(.9,.95), weight_decay=.01, foreach=False)
    return m,opt

@torch.no_grad()
def evaluate(m, rows, arm):
    totals = torch.zeros(2,dtype=torch.double)
    for a in rows.split(BATCH):
        z=m(a[:,:-1])
        y=a[:,1:]
        totals += torch.tensor([batch_loss(interface(z,arm),y).item(),
                                batch_loss(z,y).item()],dtype=torch.double)*len(a)
    return dict(zip(["native","fp32"],(totals/len(rows)).tolist()))


# Lm Experiment
def train_all():
    train, dev, full = dataset()
    rows = full.unfold(0,LEN+1,LEN)
    out = Path("checkpoints")
    out.mkdir(exist_ok=True)
    print("Train chars",len(train),"test targets",len(rows)*LEN,flush=True)
    for arm in ARMS:
        for seed in SEEDS:
            start,t0 = utc(),time.perf_counter()
            m,opt = setup(seed)
            stream = minibatches(train,seed)
            run=dict(arm=arm,seed=seed,start=start,steps=[],parameters=sum(p.numel() for p in m.parameters()))
            losses=[]
            for step in range(STEPS+1):
                if step in CHECKS:
                    point=evaluate(m,dev,arm)
                    point.update(step=step,train_loss=float(np.mean(losses)) if losses else None)
                    losses.clear()
                    run["steps"].append(point)
                    if arm=="raw":
                        torch.save((m.state_dict(),opt.state_dict()),out/f"raw-{seed}-{step}.pt")
                    if step%500==0:
                        print(arm,seed,step,point,flush=True)
                if step==STEPS:
                    break
                x,y=next(stream)
                opt.zero_grad(set_to_none=True)
                loss=batch_loss(interface(m(x),arm),y)
                losses.append(loss.item())
                loss.backward()
                opt.step()
            run["final"]=evaluate(m,rows,arm)
            run["seconds"]=round(time.perf_counter()-t0,4)
            (out/f"{arm}-{seed}.json").write_text(json.dumps(run))
            print("Done",arm,seed,run["seconds"],run["final"],flush=True)


# Lm Analysis
PAIRS = {"shift":("raw","centered"),"raw_ref":("raw","float"),"center_ref":("centered","float")}

def describe(x):
    x=torch.as_tensor(x,dtype=torch.float64).reshape(-1)
    assert torch.isfinite(x).all()
    q=x.quantile(torch.tensor([.5,.95,.99],dtype=torch.float64))
    return dict(n=x.numel(),mean=x.mean().item(),p50=q[0].item(),p95=q[1].item(),
                p99=q[2].item(),max=x.max().item())

def angles(a,b):
    a,b=a.double(),b.double()
    na,nb=a.norm(dim=-1),b.norm(dim=-1)
    ok=(na>0)&(nb>0)
    u=a[ok]/na[ok,None]
    v=b[ok]/nb[ok,None]
    deg=torch.rad2deg(2*torch.atan2((u-v).norm(dim=-1),(u+v).norm(dim=-1)))
    return deg,na[ok]/nb[ok]

def angular(a,b):
    angle,normratio=angles(a,b)
    return dict(**describe(angle),undefined=len(a)-len(angle),
                above1=int((angle>1).sum()),above5=int((angle>5).sum()),
                above90=int((angle>90).sum()),normratio=describe((normratio-1).abs()))

def joined(params):
    return torch.cat([p.detach().reshape(-1) for p in params])

def hypothetical(model, grads, snapshot):
    # Apply the real AdamW implementation to a private copy of each weight and
    # of both moments. Every comparison starts from the same optimizer history.
    copies=[p.detach().clone() for p in model.parameters()]
    opt=torch.optim.AdamW(copies,lr=LR,foreach=False)
    opt.load_state_dict(deepcopy(snapshot))
    for q,g in zip(copies,grads):
        q.grad=g.detach().clone()
    opt.step()
    return joined(copies)-joined(model.parameters())

def gradients(m, rows, state):
    keys=["float","raw","centered"]
    collected={mode:{kind:[] for kind in ["logits","hidden","head","all","update"]} for mode in keys}
    raw_logits=[]
    for batch in rows.split(BATCH):
        z=m(batch[:,:-1])
        raw_logits.append(z.detach().reshape(-1,VOCAB))
        for mode in keys:
            loss=batch_loss(interface(z,mode),batch[:,1:])
            dz,*grads=torch.autograd.grad(loss,(z,*m.parameters()),retain_graph=mode!=keys[-1])
            table=collected[mode]
            g=dz.reshape(-1,VOCAB)
            table["logits"].append(g)
            table["hidden"].append(g @ m.head.weight.detach())
            table["head"].append(grads[-1].flatten().unsqueeze(0))
            table["all"].append(joined(grads).unsqueeze(0))
            table["update"].append(hypothetical(m,grads,state).unsqueeze(0))
    for table in collected.values():
        for kind, chunks in table.items():
            table[kind]=torch.cat(chunks)
    out={}
    for label,(left,right) in PAIRS.items():
        out[label]={}
        for kind,values in collected[left].items():
            out[label][kind]=angular(values,collected[right][kind])
    return torch.cat(raw_logits), out

def loss_diff(a,b,y):
    delta=(F.cross_entropy(a,y,reduction="none")-F.cross_entropy(b,y,reduction="none")).abs()
    return dict(**describe(delta),different=int((delta>0).sum()),
                gt1e3=int((delta>.001).sum()),gt1e2=int((delta>.01).sum()),gt5e2=int((delta>.05).sum()))

def measurements(z,y):
    x,r=z.topk(2,dim=1).values.T
    margin=x-r
    raw=interface(z,"raw")
    ctr=interface(z,"centered")
    shifted=z-x[:,None]
    strict=margin>0
    guarded=strict&(r>=-32)&(x<=32)&(margin>=2**-24)
    became_tie=(bf(x)==bf(r))&strict
    ctr_tie=(bf(r-x)==0)&strict
    assert not ctr_tie[guarded].any()
    assert not (became_tie&guarded&(margin>1/8)).any()
    assert not ((bf(x)<bf(r))&strict).any()
    index=became_tie.nonzero().flatten()
    example=None
    if len(index):
        i=int(index[0])
        example=dict(i=i,x=float(x[i]),y=float(r[i]),bf_x=float(bf(x[i])),
                     bf_y=float(bf(r[i])),centered_y=float(bf(r[i]-x[i])))
    # Gap comparison in FP64. A different gap is enough to distinguish two
    # exact softmax distributions. Model CE itself always runs in FP32.
    changes=((raw.double()-bf(x).double()[:,None])!=ctr.double()).any(dim=1)
    out=dict(samples=len(z),strict=int(strict.sum()),inside=int(guarded.sum()),
             raw_tie=int(became_tie.sum()),centered_tie=int(ctr_tie.sum()),
             flip=int((raw.argmax(1)!=ctr.argmax(1)).sum()),
             gaps_changed=int(changes.sum()),example=example,
             z_abs=describe(z.abs()),z_max=describe(x),margin=describe(margin),
             std=describe(z.std(1,correction=0)),mean_abs=describe(z.mean(1).abs()))
    paths={"raw":raw,"centered":ctr,"float":z}
    for key,(a,b) in PAIRS.items():
        out[key]=loss_diff(paths[a],paths[b],y)
    out["control"]=loss_diff(z,shifted,y)
    out["plus16"]=loss_diff(raw,interface(z,"offset"),y)
    # No backward cast here. This control attributes the logit-gradient change
    # to the rounded forward values alone.
    g=[a.softmax(1)-F.one_hot(y,VOCAB) for a in [raw,ctr]]
    out["forward_only"]=angular(*g)
    return out

@torch.no_grad()
def rollout(m,dev,seed):
    # Sample a full-support, temperature-one FP32 policy with fixed weights.
    # The two alternate interfaces use the very same unrounded z at each step.
    prompt=16
    seq=dev[:,:prompt].clone()
    gen=torch.Generator().manual_seed(9000+seed)
    logits,actions=[],[]
    for t in range(prompt,LEN):
        z=m(seq)[:,-1]
        prob=z.double().softmax(1)
        action=torch.multinomial(prob,1,generator=gen)
        logits.append(z)
        actions.append(action.squeeze(-1))
        seq=torch.cat([seq,action],dim=1)
    z=torch.stack(logits,1).reshape(-1,VOCAB)
    token=torch.stack(actions,1).flatten()
    base=z.double().log_softmax(1)
    score=base.exp()-F.one_hot(token,VOCAB)
    output={}
    for mode in ["raw","centered"]:
        logp=interface(z,mode).double().log_softmax(1)
        delta=(logp-base).gather(1,token[:,None]).flatten()
        ratio=delta.exp()
        seq_ratio=delta.reshape(len(dev),-1).sum(1).exp()
        # Average conditional KL over visited states, summing the full vocabulary.
        kl=(base.exp()*(base-logp)).sum(1)
        assert kl.min()>-1e-12
        output[mode]=dict(kl=describe(kl),abs_log=describe(delta.abs()),
                          rel=describe((ratio-1).abs()),gt1pct=int(((ratio-1).abs()>.01).sum()),
                          outside20=int(((ratio<.8)|(ratio>1.2)).sum()),low=ratio.min().item(),
                          high=ratio.max().item(),seq_rel=describe((seq_ratio-1).abs()),
                          seq_outside20=int(((seq_ratio<.8)|(seq_ratio>1.2)).sum()),
                          score=angular(logp.exp()-F.one_hot(token,VOCAB),score))
    return output

def replay(seed):
    start,t0=utc(),time.perf_counter()
    root=Path("checkpoints")
    train,dev,full=dataset()
    m,_=setup(seed)
    m.eval()
    trace=[]
    for step in CHECKS:
        weights,state=torch.load(root/f"raw-{seed}-{step}.pt",map_location="cpu",weights_only=True)
        m.load_state_dict(weights)
        z,grads=gradients(m,dev,state)
        metrics=measurements(z,dev[:,1:].flatten())
        point=dict(step=step,metrics=metrics,angles=grads)
        if step in (0,100,500,1000,2000):
            point["tim"]=rollout(m,dev,seed)
        trace.append(point)
        print(seed,step,"ties",metrics["raw_tie"],"gt.01",metrics["shift"]["gt1e2"],
              "theta",round(grads["shift"]["all"]["p50"],5),flush=True)
    record=dict(seed=seed,start=start,seconds=round(time.perf_counter()-t0,4),trace=trace)
    (root/f"replay-{seed}.json").write_text(json.dumps(record,allow_nan=False))


# Monitor
def word(v):
    # RNE on FP32 bits. Compare both encodings of signed zero as the same value.
    w = v.contiguous().view(torch.int32).long() & 0xffffffff
    u = (w + 0x7fff + ((w >> 16) & 1)) >> 16
    return torch.where(u == 0x8000, 0, u)

def observe(z,limit=32):
    a,b=z.topk(2,dim=1).values.T
    interior=(a<=limit)&(b>=-limit)&((a-b)>=2**-24)
    collisions=interior&(word(a)==word(b))
    actual=interior&(a.bfloat16()==b.bfloat16())
    centered=interior&((b-a).bfloat16()==0)
    return dict(total=len(a),inside=int(interior.sum()),caught=int(collisions.sum()),
                fp=int((collisions&~actual).sum()),fn=int((actual&~collisions).sum()),
                centered=int(centered.sum()))

def monitor_all():
    from pathlib import Path
    import time,json
    root=Path("checkpoints")
    start,t0=utc(),time.perf_counter()
    _,dev,_=dataset()
    rows=[]
    with torch.no_grad():
        for seed in SEEDS:
            old=json.loads((root/f"replay-{seed}.json").read_text())["trace"]
            m,_=setup(seed)
            m.eval()
            for step,prev in zip(CHECKS,old):
                m.load_state_dict(torch.load(root/f"raw-{seed}-{step}.pt",weights_only=True)[0])
                z=torch.cat([m(a[:,:-1]) for a in dev.split(BATCH)]).view(-1,VOCAB)
                rec=observe(z)
                assert rec["inside"]==prev["metrics"]["inside"] and not (rec["fn"]+rec["fp"]+rec["centered"])
                if rec["inside"]==rec["total"]:
                    assert rec["caught"]==prev["metrics"]["raw_tie"]
                rows.append(dict(step=step,seed=seed,**rec))
    totals={k:sum(r[k] for r in rows) for k in rec}
    print(totals)
    (root/"monitor.json").write_text(json.dumps(dict(start=start,seconds=time.perf_counter()-t0,
                                                totals=totals,rows=rows)))


# Get Pythia
REVISIONS={
    0:('87c8ac0ba129db9b084502d341c6ca8dec0fa01f','17a077abfddb6c589091e292adfcc2ee82d39bfd839f5dd80aaaea42861aaf8e'),
    1000:('0fa739a8417c3c7d2a98ed3b283cacec67fd61df','09883f904c4a50de85c682cdfa0434aaf34e62392fe883e58410d12d39b1ee88'),
    10000:('ba8ccb7bc7edb63c54939d6c26cb40486d1c3d3b','0aedf62a1b389c4405e1792008488ffa9d9e1882a9f4a38b08b538da45e57e7d'),
    30000:('94104dcf689dcafe03dfadea36417c962e8f6ebd','ce26a3e625d4ec0ddf93619810c3a150a173c9a14b5014994be1422bbb676508'),
    60000:('36bad8985feff4f5a4f2103488968d41e53aabcd','b81daa0fa54c3f7ec505fe7386ec0d6cc933dd54e5365b78c5e79a45cb6ec050'),
    90000:('a46b38d7f705a32b531ad439520daad11e7a5b5e','29bd26925d0de023abaedf6a017ac225c023db473f5ad4e249b7d1dd740a4a64'),
    120000:('b17a8cb6f76b1236ca11e0ab713425ebdddadc84','6bdec8e52c30df0e24cba12c398a4526b5cf9fc29221c4ae60341ffd589abe01'),
    143000:('de3e4e2d6cbb3b1a51f90fe153ea51fcd8c7c852','737de0ce1e32a9559925b452921cdea0b12d3932133b6b0b70b61a351b9f6272')}
def fetch():
    for step,(rev,digest) in REVISIONS.items():
        dest=Path("public")/str(step)
        dest.mkdir(parents=True,exist_ok=True)
        for name in ['config.json','tokenizer.json','model.safetensors']:
            path=dest/name
            if not path.exists():
                url=f"https://huggingface.co/EleutherAI/pythia-70m/resolve/{rev}/{name}"
                subprocess.run(["curl","--fail","--silent","--show-error","--location","--retry","3",url,"-o",str(path)+".tmp"],check=True)
                Path(str(path)+".tmp").replace(path)
            if name.endswith('safetensors'):
                with open(path,"rb") as f:
                    assert hashlib.file_digest(f,"sha256").hexdigest()==digest
        print("Verified",step,flush=True)


# Public Replay
def probe():
    data = Path("input.txt").read_bytes()
    assert hashlib.sha256(data).hexdigest()=="86c4e6aa9db7c042ec79f339dcb96d42b0075e16b8fc2e86bf0ca57e2dc565ed"
    tok = Tokenizer.from_file("public/0/tokenizer.json")
    a = torch.tensor(tok.encode(data[len(data)*9//10:].decode(),add_special_tokens=False).ids)
    idx = torch.linspace(0,len(a)-129,16).long()
    assert int(idx.diff().min())>128
    return a[idx[:,None]+torch.arange(129)]

def at_checkpoint(step,rows):
    start,t0=utc(),time.perf_counter()
    m=GPTNeoXForCausalLM.from_pretrained(f"public/{step}",local_files_only=True,
          attn_implementation="eager",dtype=torch.float32).eval()
    head=m.get_output_embeddings().weight.detach()
    assert head.shape==(50304,512)
    blocks=[]
    totals=[]
    for row in rows:
        with torch.no_grad():
            z=m(row[None,:-1],use_cache=False).logits[0]
        assert torch.isfinite(z).all()
        for v,y in zip(z.split(32),row[1:].split(32)):
            totals.append(observe(v,2048))
            x,r=v.topk(2,dim=1).values.T
            a,b=interface(v,"raw"),interface(v,"centered")
            loss=lambda t:F.cross_entropy(t,y,reduction="none")
            araw,actr,ref=loss(a),loss(b),loss(v)
            half=loss(v.half().float())
            common=v.mean(-1,keepdim=True)
            meanctr=loss((v-common).bfloat16().float())
            narrow=(x<=32)&(r>=-32)&((x-r)>=2**-24)
            err=(araw-actr).abs()
            ctrl=(loss(v)-loss(v-x[:,None])).abs()
            grads=[]
            for name in ("raw","centered"):
                leaf=v.detach().requires_grad_()
                g,=torch.autograd.grad(loss(interface(leaf,name)).sum(),leaf)
                grads.append(g)
            theta,_=angles(*grads)
            htheta,_=angles(*(g@head for g in grads))
            blocks.append(dict(abs_ce=err,raw_ce=araw,center_ce=actr,ref_ce=ref,half_ce=half,
                         mean_ce=meanctr,mean_offset=common.flatten(),narrow=narrow.float(),
                         rawerr=(araw-ref).abs(),centererr=(actr-ref).abs(),halferr=(half-ref).abs(),
                         gapbig=((x-r>1/8)&(x.bfloat16()==r.bfloat16())).float(),
                         ctrl=ctrl,theta=theta,hidden=htheta,zmax=x,
                         std=v.std(-1,correction=0),margin=x-r,
                         flip=a.argmax(1)!=b.argmax(1),tie=(x>r)&(x.bfloat16()==r.bfloat16())))
    allv={k:torch.cat([q[k] for q in blocks]) for k in blocks[0]}
    stats={k:describe(v) for k,v in allv.items() if k not in ("tie","flip")}
    counts={k:sum(q[k] for q in totals) for k in totals[0]}
    assert counts["fp"]==counts["fn"]==counts["centered"]==0
    result=dict(step=step,rev=REVISIONS[step][0],start=start,seconds=time.perf_counter()-t0,
                n=len(allv["abs_ce"]),gt01=int((allv["abs_ce"]>.01).sum()),
                gt001=int((allv["abs_ce"]>.001).sum()),flips=int(allv["flip"].sum()),
                ties=int(allv["tie"].sum()),guard=counts,**stats)
    print(step,result["gt01"],result["ties"],result["theta"],counts,flush=True)
    Path(f"checkpoints/pythia-{step}.json").write_text(json.dumps(result,allow_nan=False))


# Public Angles
def stats(a,b,head):
    # Accumulate in FP64 in small blocks, so all 70M parameters need not be
    # concatenated. Each entry is a full gradient for a fixed 128-token loss.
    total=[0.,0.,0.]
    parts={}
    for i,(x,y) in enumerate(zip(a,b)):
        xx=yy=xy=0.
        for p,q in zip(x.flatten().split(524288),y.flatten().split(524288)):
            u,v=p.double(),q.double()
            xx+=u.dot(u).item()
            yy+=v.dot(v).item()
            xy+=u.dot(v).item()
        total=[x0+x1 for x0,x1 in zip(total,[xx,yy,xy])]
        if i==head:
            parts["head"]=[xx,yy,xy]
    parts["all"]=total
    parts["body"]=[v-u for v,u in zip(total,parts["head"])]
    out={}
    for name,(xx,yy,xy) in parts.items():
        assert xx>0 and yy>0
        cosine=xy/math.sqrt(xx*yy)
        assert abs(cosine)<=1+1e-10
        out[name]=math.degrees(math.acos(max(-1.,min(1.,cosine))))
        out[name+"_norm_ratio"]=math.sqrt(xx/yy)
    return out

def parameter_test(step,rows):
    start,t0=utc(),time.perf_counter()
    m=GPTNeoXForCausalLM.from_pretrained(f"public/{step}",local_files_only=True,
          attn_implementation="eager",dtype=torch.float32).eval()
    params=tuple(m.parameters())
    head=next(i for i,p in enumerate(params) if p is m.get_output_embeddings().weight)
    out={name:[] for name in PAIRS}
    for row in rows:
        z=m(row[None,:-1],use_cache=False).logits[0]
        gradients={}
        for name in ("float","raw","centered"):
            loss=F.cross_entropy(interface(z,name),row[1:])
            gradients[name]=torch.autograd.grad(loss,params,retain_graph=name!="centered")
        for name,(a,b) in PAIRS.items():
            out[name].append(stats(gradients[a],gradients[b],head))
        del gradients,z
    summary={name:{k:describe([x[k] for x in samples]) for k in samples[0]} for name,samples in out.items()}
    result=dict(step=step,start=start,seconds=time.perf_counter()-t0,rows=out,summary=summary)
    print(step,result["seconds"],[summary[k]["all"]["p50"] for k in PAIRS],flush=True)
    Path(f"checkpoints/angles-{step}.json").write_text(json.dumps(result,allow_nan=False))


# Public Tim
@torch.no_grad()
def tim_test(step,rows):
    start,t0=utc(),time.perf_counter()
    model=GPTNeoXForCausalLM.from_pretrained(f"public/{step}",local_files_only=True,
          attn_implementation="eager",dtype=torch.float32).eval()
    # Four distinct 16-token prefixes per text block, without conditioning on
    # future text. These are fixed probes, not independent samples of documents.
    prompts=rows[:,:128].reshape(-1,32)[:,:16]
    result=dict(step=step,start=start)
    for sampler,modes in [('float',['raw','centered','half']),('raw',['float'])]:
        seq=prompts.clone()
        rng=torch.Generator().manual_seed(3817)
        tracks={name:[] for name in modes}
        past=None
        for t in range(32):
            out=model.gpt_neox(seq,past_key_values=past,use_cache=True)
            past=out.past_key_values
            z=model.embed_out(out.last_hidden_state[:,-1])
            source=interface(z,sampler).double().log_softmax(-1)
            p=source.exp()
            seq=torch.multinomial(p,1,generator=rng)
            target=F.one_hot(seq.flatten(),z.shape[-1])
            for name in modes:
                alternate=z.half().float() if name=="half" else interface(z,name)
                other=alternate.double().log_softmax(-1)
                logdiff=other-source
                delta=logdiff.gather(1,seq).flatten()
                kl=-(p*logdiff).sum(1)
                theta,_=angles(target-other.exp(),target-p)
                assert len(theta)==len(seq) and kl.min()>-1e-11
                tracks[name].append((delta,kl,theta))
        for name,blocks in tracks.items():
            delta,kl,theta=[torch.stack(list(values),dim=1) for values in zip(*blocks)]
            r=delta.exp()
            sr=delta.sum(1).exp()
            result[sampler+"_to_"+name]=dict(
                tokens=delta.numel(),sequences=len(delta),kl=describe(kl),
                abs_log=describe(delta.abs()),rel=describe((r-1).abs()),
                gt1pct=int(((r-1).abs()>.01).sum()),
                below=int((r<.8).sum()),above=int((r>1.2).sum()),
                seq_rel=describe((sr-1).abs()),seq_outside20=int(((sr<.8)|(sr>1.2)).sum()),
                theta=describe(theta))
    result["seconds"]=time.perf_counter()-t0
    print(step,result["seconds"],[(k,result[k]["below"]+result[k]["above"],result[k]["kl"]["mean"])
                    for k in result if "_to_" in k],flush=True)
    Path(f"checkpoints/tim-{step}.json").write_text(json.dumps(result,allow_nan=False))


# Certificate
@torch.no_grad()
def certificate(step,rows):
    start,t0=utc(),time.perf_counter()
    m=GPTNeoXForCausalLM.from_pretrained(f"public/{step}",local_files_only=True,
       attn_implementation="eager",dtype=torch.float32).eval()
    values=[]
    example=None
    for rowidx,row in enumerate(rows):
        v=m(row[None,:-1],use_cache=False).logits[0]
        y=row[1:]
        top,indices=v.topk(2,dim=1)
        a,b=top.T
        assert ((a<=2048)&(b>=-2048)&(a-b>=2**-24)).all()
        tie=word(a)==word(b)
        # Compute the threshold from integer BF16 words. Both gaps are positive.
        flag=tie & (word(a-b)>=0x3d00)
        raw=interface(v,"raw")
        ctr=interface(v,"centered")
        assert torch.equal(tie,raw.gather(1,indices).diff(dim=1).flatten()==0)
        assert torch.equal(flag,tie&(-ctr.gather(1,indices)[:,1]>=1/32))
        def test(u,v):
            delta=(u.log_softmax(1)-v.log_softmax(1)).abs()
            return delta.gather(1,indices).amax(1),delta.gather(1,y[:,None]).flatten()
        p,target=test(raw,ctr)
        q,_=test(raw.double(),ctr.double())
        assert (p[flag]>.01).all() and (q[flag]>=1/64-1e-12).all()
        both_nt=(indices!=y[:,None]).all(1)
        if example is None and (flag & both_nt).any():
            idx=int((flag & both_nt).nonzero()[0].item())
            example=dict(row=rowidx,position=idx,
                top=top[idx].tolist(),ids=indices[idx].tolist(),label=int(y[idx]),
                raw=raw[idx,indices[idx]].tolist(),centered=ctr[idx,indices[idx]].tolist(),
                gap_delta=float(q[idx]),actual_label_delta=float(target[idx]))
        values.append(dict(certified=int(flag.sum()),actual_gt01=int(((target>.01)&flag).sum()),
                           either_gt01=int((p>.01).sum()),non_target_pairs=int((tie & both_nt).sum()),
                           fp32_violations=int((flag&(p<=.01)).sum())))
    record={k:sum(v[k] for v in values) for k in values[0]}
    print(step,record,flush=True)
    record.update(start=start,step=step,example=example,seconds=time.perf_counter()-t0)
    Path(f"checkpoints/certificate-{step}.json").write_text(json.dumps(record))


# Independent
# Newly written probes, separate from the Shakespeare samples. Take 32 targets
# per opening. These are numerical sanity checks, not a language benchmark.
OPENINGS=[
"At noon the weather station stopped reporting wind speed. I went up to the roof and found that the mast had turned in the storm. The vane was pointing south even though the flags on the bridge were leaning east.",
"Before we compare the two experimental runs, make a copy of the configuration and the list of files used to produce the plots. A single change in the batch size could explain the timing difference.",
"A row of seats faces the piano, and a second row faces the window. The person who booked the room thought the stage would be on the other side. We moved the chairs just before the rehearsal.",
"Suppose a small program computes a probability for each possible word. The sum should equal one, although a computer can only store a finite number of digits. What happens to a word with a very small chance?",
"From the first bus at seven to the last train at midnight, the corner shop stays open. Most people stop for coffee or a newspaper. On Saturdays an old bookseller sets up outside the station.",
"Every pot in the greenhouse has a label with a date. During the first week we watered the seedlings twice a day and recorded the temperature every hour. At the end of the week the smallest leaves began to change color.",
"The storage engine receives three requests in a row. Two of them write to adjacent blocks and one reads a page from the index. A worker waits for the first write to finish before it can read the page.",
"When I checked the field notes, I realized that two of the measurements used the wrong unit. Correcting them moved the average by less than a millimeter but changed which sample ranked first."
]

def direct_model(ids,w):
    T=len(ids)
    def ln(x,name):
        return F.layer_norm(x,(512,),w[name+".weight"],w[name+".bias"],1e-5)
    def affine(x,name):
        return F.linear(x,w[name+".weight"],w[name+".bias"])
    freq=10000.**(-torch.arange(0,16,2,dtype=torch.double)/16)
    phase=torch.outer(torch.arange(T,dtype=torch.double),freq).repeat(1,2)
    def rope(x):
        first=x[:,:,:16]
        rotation=torch.cat([-first[:,:,8:], first[:,:,:8]],-1)
        return torch.cat([first*phase.cos()+rotation*phase.sin(),x[:,:,16:]],dim=-1)
    x=w["gpt_neox.embed_in.weight"][ids]
    for i in range(6):
        key=f"gpt_neox.layers.{i}."
        q,k,v=affine(ln(x,key+"input_layernorm"),key+"attention.query_key_value").reshape(T,8,3,64).permute(2,1,0,3)
        raw=(rope(q) @ rope(k).transpose(1,2))/8.
        masked=raw.masked_fill(torch.ones(T,T).triu(1).bool(),float("-inf"))
        att=affine((masked.softmax(-1) @ v).transpose(0,1).reshape(T,512),key+"attention.dense")
        h=affine(ln(x,key+"post_attention_layernorm"),key+"mlp.dense_h_to_4h")
        x=x+att+affine(F.gelu(h),key+"mlp.dense_4h_to_h")
    return ln(x,"gpt_neox.final_layer_norm") @ w["embed_out.weight"].T

def round_even(x):
    # Round to nearest even with 8 significant bits. BF16 subnormal spacing
    # is 2**-133. Inputs here are finite and far below overflow.
    assert torch.isfinite(x).all() and x.abs().max()<2.**120
    _,e=torch.frexp(x)
    stride=torch.ldexp(torch.ones_like(x),torch.clamp(e-8,min=-133))
    return torch.round(x/stride)*stride

def independent_check():
    start,t0=utc(),time.perf_counter()
    tok=Tokenizer.from_file("public/0/tokenizer.json")
    weights=load_file("public/143000/model.safetensors")
    w={k:v.double().requires_grad_() for k,v in weights.items()}
    del weights
    head=list(w).index("embed_out.weight")
    rows=[]
    for text in OPENINGS:
        ids=torch.tensor(tok.encode(text,add_special_tokens=False).ids[:33])
        assert len(ids)==33
        z=direct_model(ids[:-1],w)
        with torch.no_grad():
            alt=[z,round_even(z),round_even(z-z.amax(1,keepdim=True))]
            grads=[]
            losses=[]
            for i,a in enumerate(alt):
                p=a.softmax(-1)
                losses.append(float(-p[torch.arange(32),ids[1:]].log().mean()))
                p[torch.arange(32),ids[1:]]-=1
                grads.append(round_even(p/32) if i else p/32)
        ref=torch.autograd.grad(z,tuple(w.values()),grads[0],retain_graph=True)
        row=dict(ce=losses,median_max=float(z.detach().amax(1).median()))
        for idx,key in [(1,"raw"),(2,"centered")]:
            other=torch.autograd.grad(z,tuple(w.values()),grads[idx],retain_graph=idx==1)
            row[key]=stats(other,ref,head)["all"]
            del other
        del ref
        print(row,flush=True)
        rows.append(row)
    print("FP64 median",describe([a["raw"] for a in rows])["p50"],describe([a["centered"] for a in rows])["p50"])
    Path("checkpoints/independent.json").write_text(json.dumps(dict(
        start=start,seconds=time.perf_counter()-t0,rows=rows)))


# Intervention
def offset_test(step,rows):
    start,t0=utc(),time.perf_counter()
    m=GPTNeoXForCausalLM.from_pretrained(f"public/{step}",local_files_only=True,
          attn_implementation="eager",dtype=torch.float32).eval()
    params=tuple(m.parameters())
    head=next(i for i,p in enumerate(params) if p is m.get_output_embeddings().weight)
    offset=1024 if step==60000 else -1024
    result=[]
    for row in rows:
        z=m(row[None,:-1],use_cache=False).logits[0]
        y=row[1:]
        base=F.cross_entropy(z,y,reduction="none")
        ref=torch.autograd.grad(base.mean(),params,retain_graph=True)
        raw=z+offset
        # Keep the exact order of the steps. The constant is applied to
        # the FP32 result of the head before any BF16 storage.
        cast=bf(raw)
        loss=F.cross_entropy(cast,y,reduction="none")
        grads=torch.autograd.grad(loss.mean(),params)
        a=stats(grads,ref,head)
        with torch.no_grad():
            ctrl=F.cross_entropy(raw,y,reduction="none")
            top=raw.topk(2,dim=-1).values
            result.append(dict(full=a["all"],head=a["head"],body=a["body"],
                ties=int(((top[:,0]>top[:,1])&(bf(top[:,0])==bf(top[:,1]))).sum()),
                ctrl_max=float((ctrl-base).abs().max()),mean_abs=float((loss-base).abs().mean()),
                loss=float(loss.mean()),reference=float(base.mean())))
        del grads,ref
    summary={k:describe([r[k] for r in result]) for k in result[0]}
    rec=dict(step=step,offset=offset,start=start,seconds=time.perf_counter()-t0,rows=result,
             ties=sum(r['ties'] for r in result),summary=summary)
    print(step,offset,summary["full"]["p50"],rec["ties"],summary["ctrl_max"]["max"],summary["mean_abs"]["mean"],flush=True)
    Path(f"checkpoints/offset-{step}.json").write_text(json.dumps(rec,allow_nan=False))


# Toy
# Direction bounds. See GradientAngle.lean for the real inequalities.
UNIT, GRID, CUT = 1 << 38, 256, 40


def exp_pos_upper(x):
    """Upper enclosure of exp(x), for rational 0 <= x < 5."""
    assert 0 <= x < 5
    a=s=Fraction(1)
    for i in range(1,42):
        a=a*x/i
        s+=a
    return s+(a*x/42)/(1-x/43)

def envelopes():
    # Tabulate intervals for exp(-j / GRID) without trusting libm exp.
    # Bound exp(1/GRID) by a rational Taylor polynomial and its tail.
    x=Fraction(1,GRID)
    up=exp_pos_upper(x)
    low=sum((x**i/math.factorial(i) for i in range(12)),Fraction(0))
    unit=1<<100
    lower,upper=math.floor(unit/up),math.ceil(unit/low)
    a=b=unit
    wlo,whi=[],[]
    for _ in range(GRID*CUT+1):
        wlo.append(a*UNIT//unit)
        whi.append((b*UNIT+unit-1)//unit)
        a=a*lower//unit
        b=(b*upper+unit-1)//unit
    wlo[-1]=0   # A gap at least CUT can be arbitrarily large.
    costs={}
    for name in ("raw","centered"):
        out=[]
        for L in POWERS:
            eps=Fraction(L)/512+(Fraction(1,4096) if name=="centered" else 0)
            u=exp_pos_upper(eps)-1
            out.append([(w*u.numerator+u.denominator-1)//u.denominator for w in whi])
        costs[name]=np.asarray(out,dtype=np.int64)
    return np.asarray(wlo,dtype=np.int64),np.asarray(whi,dtype=np.int64),costs

def budget_rows(logits,target,operand,mode,tables):
    # Exact power-of-two scaling of finite FP32 inputs. Bracket each gap
    # using integer floor/ceil of its endpoints, then use the table above.
    lowcost,_,costs=tables
    cost=costs[mode]
    v=logits.numpy()
    assert np.isfinite(v).all() and np.abs(v).max()<=2048
    ids=np.arange(len(v)),target.numpy()
    col=np.abs(operand.numpy())
    k=np.searchsorted(POWERS,col)
    assert k.max()<len(POWERS)
    scaled=v*GRID
    scaled[ids]=-np.inf
    peak=scaled.max(1,keepdims=True)
    scaled[ids]=peak.ravel()
    last=GRID*CUT
    gmin=np.clip(np.floor(peak)-np.ceil(scaled),0,last).astype(np.int32)
    gmax=np.clip(np.ceil(peak)-np.floor(scaled),0,last).astype(np.int32)
    a=cost[k,gmin]
    base=lowcost[gmax]
    a[ids]=base[ids]=0
    # Both paths are exact at these zeros.
    a[v==0 if mode=="raw" else v==v.max(1,keepdims=True)]=0
    assert max(int(a.max()),UNIT)*v.shape[1]<2**63
    A=a.sum(axis=1)
    Z=base.sum(axis=1)
    assert (A>=0).all() and (Z>0).all()
    # The form 2*A^2 <= (r*Z)^2 can also be checked purely in integers.
    # 0.01745 is strictly below sin(pi/180).
    cert=torch.tensor([2*(100000*int(x))**2<=(1745*int(y))**2 for x,y in zip(A,Z)])
    r=torch.tensor(A,dtype=torch.double)*math.sqrt(2)/torch.tensor(Z,dtype=torch.double)
    bound=torch.rad2deg(torch.asin(r.clamp_max(1.))).clamp_max(45.)
    return dict(weighted=bound,radius=r,one_degree=cert,
                top_numerator=torch.from_numpy(A),bottom_denominator=torch.from_numpy(Z))


def direction(z,y):
    # A scaled CE logit gradient. Avoid 1 - p_y cancellation entirely.
    v=z.double().clone()
    v.scatter_(1,y[:,None],-torch.inf)
    q=v.softmax(1)
    q.scatter_(1,y[:,None],-1.)
    return q


def angle_envelope(d):
    return torch.rad2deg(2*torch.atan(torch.tanh(d/4)/math.sqrt(3))).clamp_max(45.)


def flip_demo():
    start,t0=utc(),time.perf_counter()
    data={}
    for mode in ('float','raw','centered'):
        w=torch.tensor(0.,requires_grad=True)
        z=torch.stack((torch.stack((16+3/16+w,w.new_tensor(16.))),
                       torch.stack((7/32-w,w.new_tensor(0.)))))
        logits=interface(z,mode)
        loss=F.cross_entropy(logits,torch.tensor([0,0]))
        g,dt=torch.autograd.grad(loss,(z,w))
        assert (logits[:,0]>logits[:,1]).all()
        data[mode]=dict(stored=logits.tolist(),dz=g.tolist(),dw=dt.item())
    assert data["float"]["dw"]<0<data["raw"]["dw"] and data["centered"]["dw"]<0
    v=torch.tensor([[16.25,16.0625+2**-19,16.0625]])
    stored=bf(v)
    t=torch.tensor([0])
    assert torch.equal(stored,torch.tensor([[16.25,16.125,16.]]))
    theta=angles(direction(v,t),direction(stored,t))[0].item()
    assert 2.06<theta<2.07
    data["boundary"]=dict(original=v[0].tolist(),stored=stored[0].tolist(),angle=theta,
        ceiling=angle_envelope(torch.tensor(.125,dtype=torch.double)).item())
    data.update(start=start,seconds=time.perf_counter()-t0)
    Path("checkpoints/flip.json").write_text(json.dumps(data))
    print("flip",data,flush=True)


def angle_sample(step,rows):
    start,t0=utc(),time.perf_counter()
    m=GPTNeoXForCausalLM.from_pretrained(f"public/{step}",local_files_only=True,
        attn_implementation="eager",dtype=torch.float32).eval()
    tables=envelopes()
    stats={arm:[] for arm in ("raw","centered")}
    exceptions={"raw":[],"centered":[]}
    evidence=[]
    for block,row in enumerate(rows):
        with torch.no_grad():
            z=m(row[None,:-1],use_cache=False).logits[0]
        y=row[1:]
        assert torch.isfinite(z).all() and z.abs().max()<=2048
        # Exclude the label before computing the rowwise variation.
        nonlabel=z.clone().scatter_(1,y[:,None],-torch.inf)
        winner=nonlabel.argmax(1,keepdim=True)
        ref=direction(z,y)
        def backward(mode):
            leaf=z.detach().requires_grad_()
            return torch.autograd.grad(F.cross_entropy(interface(leaf,mode),y,reduction="sum"),leaf)[0]
        ref32=backward('float')
        for arm,acc in stats.items():
            operand=z if arm=="raw" else z-z.amax(1,keepdim=True)
            budget=budget_rows(z,y,operand,arm,tables)
            # Compute the range bound and mass-weighted bound before casting.
            mag=operand.abs().amax(1).double()
            assert (mag>0).all() and (mag<=2048).all()
            limit=torch.exp2(torch.ceil(mag.log2()).clamp_min(0))
            assert (limit>=mag).all()
            prior=limit/256+(2**-11 if arm=="centered" else 0)
            coarse=angle_envelope(prior)
            best=torch.minimum(budget["weighted"],coarse)
            assert (operand.gather(1,winner)==operand.clone().scatter_(
                1,y[:,None],-torch.inf).amax(1,keepdim=True)).all()
            stored=bf(operand)
            assert torch.equal(stored,interface(z,arm))
            peak=stored.clone().scatter_(1,y[:,None],-torch.inf).amax(1,keepdim=True)
            assert (peak==stored.gather(1,winner)).all()
            observed=angles(ref,direction(stored,y))[0]
            assert len(observed)==len(y)
            # The data-dependent bound uses non-target errors. The range-only
            # envelope uses all operands, including the label, before BF16 storage.
            error=stored.double()-z.double()
            hi=error.clone().scatter_(1,y[:,None],-torch.inf).amax(1)
            lo=error.scatter_(1,y[:,None],torch.inf).amin(1)
            spread=hi-lo
            assert (spread<=prior+1e-11).all()
            cap=angle_envelope(spread)
            assert (observed<=cap+1e-9).all() and (observed<=best+1e-9).all()
            # Capture both sides of the return cast on every token. With
            # reduction=sum, each row is a single hard-label CE gradient.
            after=backward(arm)
            leaf=stored.detach().requires_grad_()
            before=torch.autograd.grad(F.cross_entropy(leaf,y,reduction="sum"),leaf)[0]
            assert torch.equal(bf(before),after)
            assert before.size(1)<=65536 and before.abs().max()<=2
            assert (before.abs().amax(1)>=2**-100).all()
            assert (after.abs().amax(1)>0).all() and (ref32.abs().amax(1)>0).all()
            actual=angles(ref32,after)[0]
            pre_angle=angles(ref32,before)[0]
            return_angle=angles(before,after)[0]
            assert len(actual)==len(pre_angle)==len(return_angle)==len(y)
            assert (return_angle<=.225+1e-9).all()
            assert (actual<=pre_angle+return_angle+1.e-8).all()
            # This is deliberately a comparison across scopes. Neither the
            # FP32 CE implementation nor the return cast is in 'best'.
            outside=(actual>best+1e-8)
            for j in torch.where(outside)[0].tolist():
                small=lambda a,b:float(angles(a[j:j+1],b[j:j+1])[0][0])
                exceptions[arm].append(dict(block=block,position=j,label=int(y[j]),
                    observed=float(observed[j]),budget=float(best[j]),before=small(ref32,before),
                    returned=small(ref32,after),return_only=small(before,after),
                    fp32_error=small(ref32,ref),cap_A=int(budget["top_numerator"][j]),
                    cap_Z=int(budget["bottom_denominator"][j])))
            for j,vals in enumerate(zip(y.tolist(),budget["top_numerator"].tolist(),
                    budget["bottom_denominator"].tolist(),budget["one_degree"].tolist(),
                    mag.tolist(),limit.tolist(),spread.tolist(),coarse.tolist(),
                    budget["weighted"].tolist(),best.tolist(),observed.tolist(),
                    pre_angle.tolist(),return_angle.tolist(),actual.tolist())):
                evidence.append([step,arm,block,j,*vals])
            acc.append(dict(**budget,best=best,spread=spread,angle=observed,limit=limit,operand_max=mag,
                         bound=cap,range_bound=coarse,pytorch=actual,
                         before=pre_angle,return_only=return_angle,
                         outside_forward_bound=(actual>cap+1e-8).double()))
    report=dict(step=step,start=start)
    for arm,acc in stats.items():
        joined={k:torch.cat([d[k] for d in acc]) for k in acc[0]}
        A=joined.pop("top_numerator")
        Z=joined.pop("bottom_denominator")
        cert=joined.pop("one_degree")
        idx=int(joined["radius"].argmax())
        v={k:describe(t) for k,t in joined.items()}
        v.update(worst_A=A[idx].item(),worst_Z=Z[idx].item(),certified1=int(cert.sum()),
                 beyond_autograd=int((joined["pytorch"]>joined["best"]+1e-8).sum()),
                 beyond_pre=int((joined["before"]>joined["best"]+1e-8).sum()),
                 beyond_combined=int((joined["pytorch"]>joined["best"]+.225+1e-8).sum()),
                 beyond_one=int((joined["angle"]>1).sum()))
        v.update(below1=int((joined["range_bound"]<=1).sum()),
                 below_2_07=int((joined["range_bound"]<=2.07).sum()),
                 inside32=int((joined["limit"]<=32).sum()),
                 undefined=len(joined["angle"])-len(joined["pytorch"]),
                 exceeds=int(joined["outside_forward_bound"].sum()),
                 hits45=int((joined["bound"]==45.).sum()),
                 limits={str(int(L)):int((joined["limit"]==L).sum()) for L in joined["limit"].unique()})
        print(step,arm,v["limits"],*[round(v[k][n],6) for k in ("angle","range_bound","weighted","best") for n in ("p50","max")],"certified",v["certified1"],"autograd outside",v["beyond_autograd"],flush=True)
        v["counterexamples"]=exceptions[arm]
        if exceptions[arm]: print("outside",exceptions[arm][0],flush=True)
        report[arm]=v
    csvpath=Path(f"checkpoints/direction-{step}.csv")
    with csvpath.open("w",newline="") as file:
        writer=csv.writer(file)
        writer.writerow(["step","path","block","position","label","A_upper_x2_38",
            "Z_lower_x2_38","weighted_certified_one_degree","max_abs_operand","L",
            "competitor_error_spread","range_deg","weighted_deg","bound_deg",
            "forward_observed_deg","before_return_deg","return_only_deg","autograd_deg"])
        writer.writerows(evidence)
    report["directions_sha256"]=hashlib.sha256(csvpath.read_bytes()).hexdigest()
    report["seconds"]=time.perf_counter()-t0
    Path(f"checkpoints/turn-{step}.json").write_text(json.dumps(report,allow_nan=False))


def exact_dot(xs,ys):
    """Return 2^346 times the exact inner product of two finite FP32 vectors."""
    assert len(xs)==len(ys)
    hi=np.zeros(555,dtype=np.int64)
    lo=np.zeros_like(hi)
    assert sum(a.numel() for a in xs)<2**28
    for x,y in zip(xs,ys):
        assert x.dtype==y.dtype==torch.float32 and x.shape==y.shape
        a=x.detach().numpy().reshape(-1)
        b=y.detach().numpy().reshape(-1)
        for j in range(0,len(a),524288):
            # Two 24-bit significands have at most 48 bits in their product.
            # All nonzero binary32 products are normal in binary64.
            s=slice(j,j+524288)
            product=np.multiply(a[s],b[s],dtype=np.float64)
            assert np.isfinite(product).all()
            m,e=np.frexp(product)
            m=np.ldexp(m,48).astype(np.int64)
            ix=e+298
            # Each bucket sums exact integers under 2^52 in magnitude.
            hi+=np.bincount(ix,weights=m>>24,minlength=len(hi)).astype(np.int64)
            lo+=np.bincount(ix,weights=m&0xffffff,minlength=len(lo)).astype(np.int64)
    return sum((((int(h)<<24)+int(l))<<j) for j,(h,l) in enumerate(zip(hi,lo)))


def check_dot():
    rng=np.random.default_rng(3)
    a=rng.integers(0,2**32,(2,4096),dtype=np.uint32).view(np.float32)
    a[~np.isfinite(a)]=0
    a[:,:4]=[[0,2**-149,2**-126,2**127],[0,-2**-149,2**-149,2**127]]
    ground=sum(Fraction(float(x))*Fraction(float(y)) for x,y in a.T)
    assert exact_dot([torch.from_numpy(a[0])],[torch.from_numpy(a[1])])==ground*2**346
    print("Exact accumulation independently checked against rational arithmetic.",flush=True)


def full_budget(rows):
    check_dot()
    step=143000
    start,t0=utc(),time.perf_counter()
    m=GPTNeoXForCausalLM.from_pretrained(f"public/{step}",local_files_only=True,
        attn_implementation="eager",dtype=torch.float32).eval()
    params=tuple(m.parameters())
    out=[]
    for i,row in enumerate(rows):
        z=m(row[None,:-1],use_cache=False).logits[0]
        def grad(arm):
            loss=F.cross_entropy(interface(z,arm),row[1:])
            return torch.autograd.grad(loss,params,retain_graph=arm!="centered")
        g=grad("float")
        aa=exact_dot(g,g)
        assert aa>0
        item=dict(block=i,norm2=str(aa))
        for arm in ("raw","centered"):
            other=grad(arm)
            bb,ab=exact_dot(other,other),exact_dot(g,other)
            del other
            err2=aa+bb-2*ab
            assert err2>=0 and bb>0 and ab*ab<=aa*bb
            r=math.sqrt(err2/aa)
            theta=math.degrees(math.acos(ab/math.sqrt(aa*bb)))
            ceiling=math.degrees(math.asin(r)) if err2<aa else None
            assert ceiling is None or theta<=ceiling+1e-7
            item[arm]=dict(error2=str(err2),other_norm2=str(bb),dot=str(ab),radius=r,
                angle=theta,upper=ceiling,within003=err2*1000**2<=aa*3**2,
                within1deg=err2*100000**2<=aa*1745**2)
        del g,z
        print(i,item['raw']['upper'],item['centered']['upper'],round(time.perf_counter()-t0,2),flush=True)
        out.append(item)
    result=dict(step=step,start=start,rows=out,seconds=time.perf_counter()-t0)
    Path("checkpoints/gradient-ball.json").write_text(json.dumps(result,allow_nan=False))


# A pre-cast bound for the untied output matrix, on a whole block. Work
# with sums because dividing both gradients by the same count preserves angle.
def gram_integer(values):
    # Exact integer matrix product through binary64. No term or partial sum
    # reaches 2^53, independently of reassociation into sums of products.
    assert values.dtype==np.int64
    assert int(np.abs(values).max())*int(np.abs(values).sum(1).max())<2**52
    v=values.astype(np.float64)
    return (v@v.T).astype(np.int64)


def head_interval(z,h,targets,tab):
    # The common maximum is over all classes. Here even the correct class
    # matters because a change in length alters cancellation across tokens.
    wlo,whi,costs=tab
    operand=(z-z.amax(1,keepdim=True)).numpy()
    assert np.isfinite(operand).all() and np.abs(operand).max()<=2048
    assert np.isfinite(z.numpy()).all() and z.abs().max()<=2048
    scaled=z.numpy()*GRID
    peak=scaled.max(1,keepdims=True)
    gmin=np.clip(np.floor(peak)-np.ceil(scaled),0,GRID*CUT).astype(np.int32)
    gmax=np.clip(np.ceil(peak)-np.floor(scaled),0,GRID*CUT).astype(np.int32)
    k=np.searchsorted(POWERS,np.abs(operand))
    a=costs["centered"][k,gmin]
    a[scaled==peak]=0
    lo,hi=wlo[gmax],whi[gmin]
    assert max(UNIT,int(a.max()))*z.shape[1]<2**63
    A=a.sum(1,keepdims=True)
    Z,T=lo.sum(1,keepdims=True),hi.sum(1,keepdims=True)
    assert (A<Z).all() and (Z<=T).all()
    Q=1<<22
    # Bounds on p_i and on |p'_i - p_i|, all at the same fixed-point scale.
    # p' - p = (Δw - p ΔZ)/Z' with Z' >= Z - A.
    assert UNIT*Q+int(T.max())<2**63
    L=lo*Q//T
    U=(hi*Q+Z-1)//Z
    assert ((L>=0)&(U>=L)).all() and int(U.max())<2*Q
    assert Q*int(a.max())+int(U.max())*int(A.max())+int(Z.max())<2**63
    D=(Q*a+U*A+Z-A-1)//(Z-A)
    y=targets.numpy()
    hot=(y[:,None]==y[None,:]).astype(np.int64)*Q*Q
    low=gram_integer(L)-(U[:,y]+U[:,y].T)*Q+hot
    high=gram_integer(U)-(L[:,y]+L[:,y].T)*Q+hot
    assert (high>=low).all()
    delta=gram_integer(D)
    # H_j lies within one integer unit of this grid. Bracket all h_s · h_t.
    scale=2.**(19-math.ceil(math.log2(float(h.abs().max()))))
    assert scale>=1 and math.isfinite(scale)
    H=np.rint(h.numpy().astype(np.float64)*scale).astype(np.int64)
    err=np.abs(H).sum(1,keepdims=True)
    width=err+err.T+h.shape[1]
    prod=gram_integer(H)
    # G = sum_t g_t h_t^T. Expand ||G||_F^2 into pairs of row dot products.
    # Arbitrary-precision products here avoid overflow in signed lower sums.
    norm2=error2=0
    for x,y,q,b,c in zip(*[v.ravel().tolist() for v in (low,high,delta,prod,width)]):
        norm2+=min(x*(b-c),x*(b+c),y*(b-c),y*(b+c))
        error2+=q*(abs(b)+c)
    assert 0<=error2<norm2
    return dict(norm2_lower=str(norm2),error2_upper=str(error2),scale=int(scale)*Q,
        radius=math.sqrt(error2/norm2),upper=math.degrees(math.asin(math.sqrt(error2/norm2))),
        within1deg=error2*100000**2<=norm2*1745**2)


@torch.no_grad()
def head_budget(rows):
    step=143000
    start,t0=utc(),time.perf_counter()
    m=GPTNeoXForCausalLM.from_pretrained(f"public/{step}",local_files_only=True,
        attn_implementation="eager",dtype=torch.float32).eval()
    assert m.get_output_embeddings().weight is not m.get_input_embeddings().weight
    tab=envelopes()
    out=[]
    for i,row in enumerate(rows):
        result=m(row[None,:-1],use_cache=False,output_hidden_states=True)
        h,z=result.hidden_states[-1][0],result.logits[0]
        assert torch.equal(m.get_output_embeddings()(h),z)
        diag=head_interval(z,h,row[1:],tab)
        # Only now, after the bound, try the actual cast. FP64 evaluates
        # the idealized real-valued backward map for the comparison.
        def gradient(v):
            p=v.double().softmax(1)
            p[torch.arange(len(p)),row[1:]]-=1
            return p.T@h.double()
        g=gradient(z)
        r=gradient(interface(z,"centered"))
        actual=(r-g).norm()/g.norm()
        assert actual<=diag['radius']+1e-10
        sc=diag["scale"]**2
        assert int(diag["norm2_lower"])/sc<=g.square().sum().item()
        assert int(diag["error2_upper"])/sc>=(r-g).square().sum().item()
        cosine=(g*r).sum()/(g.norm()*r.norm())
        diag.update(block=i,angle=math.degrees(math.acos(cosine.item())),observed_radius=actual.item())
        assert diag['angle']<=diag['upper']+1e-8
        del r,g
        print("head",i,diag['upper'],diag['angle'],flush=True)
        out.append(diag)
    result=dict(step=step,start=start,rows=out,seconds=time.perf_counter()-t0)
    Path("checkpoints/head-ball.json").write_text(json.dumps(result,allow_nan=False))


def toy():
    start,t0=utc(),time.perf_counter()
    h=torch.tensor([[0.,1/32],[16.,1/32]])
    w=torch.tensor([[1.,1.],[1.,0.]])
    logits=F.linear(h,w)
    # The inputs and weights in this two-term dot product are exactly representable.
    stored=F.linear(h.bfloat16(),w.bfloat16()).float()
    assert torch.equal(stored,bf(logits))
    losses=[F.cross_entropy(z,torch.tensor([0,0]),reduction="none").tolist()
            for z in (logits,stored,interface(logits,"centered"))]
    demo=[]
    for delta in [1/128,1/64,1/32,1/16,1/8,1/4,1/2,1,2,4]:
        offsets=torch.tensor([0.]+[2.**e for e in range(-1,12)])
        z=torch.stack([offsets+delta,offsets],dim=1)
        b=bf(z)
        labels=torch.zeros(len(z),dtype=torch.long)
        demo.append(dict(delta=delta,c=offsets.tolist(),stored=b.tolist(),
                    raw=F.cross_entropy(b,labels,reduction="none").tolist(),
                    ref=F.cross_entropy(z,labels,reduction="none").tolist(),
                    centered=F.cross_entropy(interface(z,"centered"),labels,reduction="none").tolist()))
    tri=torch.tensor([[0,1/32,0]],dtype=torch.double)
    def ideal_gradient(v):
        p=v.softmax(1)
        p[:,0]-=1
        return p
    angle=angles(ideal_gradient(tri),ideal_gradient(bf(tri+16).double()))[0].item()
    rec=dict(start=start,seconds=time.perf_counter()-t0,losses=losses,table=demo,three=angle)
    Path("checkpoints/toy.json").write_text(json.dumps(rec))

def bundle():
    root=Path("checkpoints")
    records=[]
    def add(key,label,figures):
        rec=json.loads((root/(key+".json")).read_text())
        records.append(dict(name=label,key=key,figures=figures,**rec))
    add("toy","Two- and three-class examples",[1])
    add("proof","SMT checks",[2])
    for step in REVISIONS:
        add(f"pythia-{step}",f"Pythia · {step:,} · logits",[2,3])
        add(f"certificate-{step}",f"Pythia · {step:,} · CE check",[2])
        add(f"angles-{step}",f"Pythia · {step:,} · backward",[4])
        add(f"tim-{step}",f"Pythia · {step:,} · rollouts",[7])
    for seed in SEEDS:
        for arm in ARMS:
            add(f"{arm}-{seed}",f"Character LM · {arm} · seed {seed}",[6])
        add(f"replay-{seed}",f"Character LM · replay · seed {seed}",[6,7])
    add("monitor","Character LM · tie detector",[6])
    add("independent","Independent FP64 check",[4])
    for step in (60000,143000):
        add(f"offset-{step}",f"Pythia · {step:,} · offset intervention",[4])
    add("angle-proof","SMT checks for gradient bounds",[5])
    add("flip","Rank-preserving rotation and two-token reversal",[5])
    add("gradient-ball","Full gradient differences in exact integer units",[5])
    add("head-ball","Pre-cast bounds for LM head weights",[5])
    for step in REVISIONS:
        add(f"turn-{step}",f"Pythia · {step:,} · logit direction bounds",[5])
    data=dict(code_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
              torch=torch.__version__,python=platform.python_version(),records=records)
    lean=Path("GradientAngle.lean")
    if lean.is_file():
        data["lean_sha256"]=hashlib.sha256(lean.read_bytes()).hexdigest()
    Path("results.json").write_text(json.dumps(data,separators=(",",":"),allow_nan=False)+"\n")

if __name__=="__main__":
    if args.part in ("all","small","public","bounds"):
        if not Path("input.txt").exists():
            subprocess.run(["curl","-fsSL","--retry","3",
                "https://raw.githubusercontent.com/karpathy/char-rnn/6f9487a6fe5b420b7ca9afb0d7c078e37c1d1b4e/data/tinyshakespeare/input.txt",
                "-o","input.txt"],check=True)
        dataset()  # checks the exact data digest
        if args.part!="bounds":
            toy()
    if args.part in ("all","small"):
        train_all()
        for seed in SEEDS:
            replay(seed)
        monitor_all()
    if args.part in ("all","public","offset","bounds"):
        from transformers import GPTNeoXForCausalLM
        from tokenizers import Tokenizer
        from safetensors.torch import load_file
        fetch()
        if args.part!="offset":
            flip_demo()
            rows=probe()
            for step in REVISIONS:
                angle_sample(step,rows)
            head_budget(rows)
            full_budget(rows)
            if args.part=="bounds":
                raise SystemExit(0)
        for step in (60000,143000):
            offset_test(step,probe())
        if args.part=="offset":
            raise SystemExit(0)
        for step in REVISIONS:
            rows=probe()
            at_checkpoint(step,rows)
            certificate(step,rows)
            parameter_test(step,rows)
            tim_test(step,rows)
        independent_check()
    if args.part in ("all","bundle"):
        bundle()
