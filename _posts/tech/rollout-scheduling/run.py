"""Rollout scheduling notebook. Python 3.12.12 with numpy==2.4.3.
Run python3 run.py > replay.json. Add --raw DIRECTORY for per-seed data. Timing and start dates will vary.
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



# Controlled one-decision learning experiment. No network access.
import numpy as np

ARMS = ("cap", "random", "permuted", "quota")
SEEDS = tuple(range(71000,71128))
WARM, STEPS, NTEST = 7, 128, 4096
G, FEATURE, LR, EPS = 8, 24, .2, .2


def gradient(x, y, uniforms, old_logit, new_logit, keep):
    """Group-relative clipped ascent. x: [seeds, jobs, features].
    Actions, propensities and advantages are fixed when differentiating.
    """
    p0 = 1 / (1 + np.exp(-old_logit))
    p1 = 1 / (1 + np.exp(-new_logit))
    a = (uniforms < p0[...,None]).astype(np.float64)
    r = (a == y[...,None]).astype(np.float64)
    adv = r - r.mean(axis=-1,keepdims=True)
    log0 = -np.logaddexp(0., (1 - 2*a)*old_logit[...,None])
    log1 = -np.logaddexp(0., (1 - 2*a)*new_logit[...,None])
    ratio = np.exp(log1 - log0)
    clipped = ((ratio>1+EPS) & (adv>0)) | ((ratio<1-EPS) & (adv<0))
    scale = np.where(clipped,0.,ratio*adv*(a-p1[...,None])).mean(axis=-1)
    grad = np.einsum('ij,ijk->ik', np.where(keep,scale,0.), x) / 4
    kl = np.logaddexp(0.,new_logit)-np.logaddexp(0.,old_logit)+p0*(old_logit-new_logit)
    assert kl.min()>-1e-12 and np.isfinite(grad).all()
    return grad, clipped.mean(-1), kl


def make_jobs(rng):
    """Same (feature vector, uniforms, service class) for every schedule."""
    service = np.arange(8) >= 4
    t = WARM + STEPS
    z = rng.standard_normal((t,8,FEATURE))
    u = rng.random((t,8,G))
    # Each row has 4 early slots. Draw a constrained random assignment
    # of 3 fast and 1 slow to these slots and the complement to the rest.
    a = rng.random((t,4)).argsort(axis=1)
    b = rng.random((t,4)).argsort(axis=1)+4
    raw = np.concatenate((a[:,:3],b[:,:1],a[:,3:],b[:,1:]),axis=1)
    jitter = rng.random((t,2,4)).argsort(axis=-1)
    order = np.take_along_axis(raw.reshape(t,2,4),jitter,axis=2).reshape(t,8)
    lag = order.argsort(axis=1)
    assert np.all((lag[:,4:]<=3).sum(axis=1)==1)
    reassign = rng.random((t,8)).argsort(axis=1)
    keep = lag <= 3
    uniform = reassign <= 3
    two = (lag.reshape(t,2,4).argsort(axis=2).argsort(axis=2) < 2).reshape(t,8)
    slots = np.stack([lag,lag,reassign,lag])
    masks = np.stack([keep,uniform,uniform,two])
    slots[:,:WARM] = 0
    masks[:,:WARM] = np.isin(np.arange(8),[0,1,4,5])
    assert np.all(masks.sum(-1)==4)
    assert np.all(masks[3,:,service].sum(0)==2)
    assert np.all(np.sort(slots[:,WARM:],axis=2)==np.arange(8))
    return z,u,slots,masks


def summarize(v, indices):
    """Paired resampling unit is always a seed, never a token."""
    return [round(float(s),6) for s in (v.mean(),*np.quantile(v[indices].mean(1),[.025,.975]))]


def run_panel(offset, test_vectors, arrays, indices):
    z,uniforms,slots,mask = arrays
    n = len(z)
    rows = np.arange(n)[:,None]
    x = np.zeros((*z.shape[:-1],2*FEATURE))
    x[:,:,:4,:FEATURE] = z[:,:,:4]
    x[:,:,4:,offset:offset+FEATURE] = z[:,:,4:]
    y = z.sum(-1)>0
    runs = {}
    for fresh in (False, True):
        mode = 'fresh' if fresh else 'lag'
        for j,arm in enumerate(ARMS):
            # all 8 candidate groups have a well-defined behaviour policy.
            # In the control their nominal lags are used for selection only.
            ages = np.zeros_like(slots[:,j]) if fresh else slots[:,j]
            chosen = mask[:,j]
            history = np.zeros((WARM+STEPS+1,n,2*FEATURE))
            clip_sum,kl_sum = np.zeros((2,n))
            by_time = []
            for t in range(WARM+STEPS):
                old = history[t-ages[:,t],rows]
                z0 = np.einsum("ijf,ijf->ij",old,x[:,t])
                z1 = np.einsum("if,ijf->ij",history[t],x[:,t])
                g,clipped,kl = gradient(x[:,t],y[:,t],uniforms[:,t],z0,z1,chosen[:,t])
                history[t+1] = history[t]+LR*g
                if t>=WARM:
                    clip_sum += (clipped*chosen[:,t]).sum(1)
                    kl_sum += (kl*chosen[:,t]).sum(1)
                if (t+1-WARM) in (0,1,2,4,8,16,32,64,96,128):
                    by_time.append([t+1-WARM, *analytic(history[t+1],offset).mean(axis=0).round(6).tolist()])
            final = history[-1]
            exact = analytic(final,offset)
            # Test inputs independent of every training job, paired across arms.
            hit = np.zeros((n,2))
            for k,s in enumerate([0,offset]):
                u = test_vectors[:,k]
                a = np.einsum("isf,if->is",u,final[:,s:s+FEATURE])>0
                hit[:,k] = (a==(u.sum(-1)>0)).mean(1)*100
            margin = hit-exact
            assert np.max(abs(margin.mean(0))) < .25
            select = chosen[:,WARM:]
            hist = np.stack([((ages[:,WARM:]==i)&select).sum((1,2)) for i in range(8)],axis=1)
            assert np.all(hist.sum(1)==STEPS*4)
            if arm in ('cap','permuted') and not fresh:
                assert np.all(hist[:,:4]==STEPS)
            stats = dict(macro=hit.mean(1),fast=hit[:,0],slow=hit[:,1],
                         exact=exact.mean(1),slow_n=select[:,:,4:].sum((1,2)),
                         mean_lag=hist@np.arange(8)/(STEPS*4),
                         clip_pct=100*clip_sum/(STEPS*4),kl=kl_sum/(STEPS*4))
            if fresh:
                assert not clip_sum.any() and np.max(abs(kl_sum))<1e-12
            runs[mode+'_'+arm]=dict(stats=stats,hist=hist,by_time=by_time,
                                     exact=exact,weights=final)
    assert np.array_equal(runs["fresh_random"]["weights"],runs["fresh_permuted"]["weights"])
    assert np.all(runs['lag_cap']['stats']['slow_n']==STEPS)
    assert np.all(runs['lag_quota']['stats']['slow_n']==STEPS*2)
    # Save raw values for paired inference and the final weight audit.
    compact, raw, deltas = {}, {}, {}
    for key,run in runs.items():
        compact[key] = dict(summary={k:summarize(v,indices) for k,v in run['stats'].items()},
                            lag_counts=run['hist'].sum(axis=0).tolist(),curve=run['by_time'])
        raw[key] = dict(samples={k:v.round(10).tolist() for k,v in run['stats'].items()},
                        exact_by_class=run['exact'].round(10).tolist(),
                        final_weights=run['weights'].round(12).tolist())
    for x,y in [('lag_random','lag_cap'),('lag_permuted','lag_cap'),
                ('lag_quota','lag_cap'),('lag_random','lag_permuted'),
                ('fresh_random','fresh_cap'),('lag_quota','lag_random'),
                ('lag_cap','fresh_cap'),('lag_random','fresh_random')]:
        contrasts={}
        for k in ('macro','fast','slow','exact'):
            v=runs[x]['stats'][k]-runs[y]['stats'][k]
            contrasts[k]=dict(ci=summarize(v,indices),wins=int((v>0).sum()),ties=int((v==0).sum()))
        deltas[x+'-'+y]=contrasts
    return dict(offset=offset, arms=compact, delta=deltas),raw


def analytic(w,offset):
    # For isotropic Gaussian inputs, the fraction on the same side of two
    # hyperplanes is 1 - angle/pi. The angle with the all-ones vector suffices.
    def probability(v):
        cos=v.sum(1)/(np.linalg.norm(v,axis=1)*np.sqrt(FEATURE))
        return 100*(1-np.arccos(np.clip(cos,-1,1))/np.pi)
    return np.stack([probability(w[:,s:s+FEATURE]) for s in [0,offset]],axis=1)


def single(archive=None):
    rngs=[np.random.default_rng(i) for i in SEEDS]
    arrays=tuple(np.stack(a) for a in zip(*(make_jobs(r) for r in rngs)))
    test = np.stack([r.standard_normal((2,NTEST,FEATURE)) for r in rngs])
    indices=np.random.default_rng(311780).integers(0,len(SEEDS),(20000,len(SEEDS)))
    out, raw = [], {}
    for offset in [12,0,24]:
        panel,rows=run_panel(offset,test,arrays,indices)
        out.append(panel)
        raw[str(offset)]=rows
    if archive:
        Path(archive).mkdir(exist_ok=True,parents=True)
        (Path(archive)/'single-seeds.json').write_text(json.dumps(dict(seeds=SEEDS,results=raw),
                            allow_nan=False,separators=(",",":"))+"\n")
    return dict(numpy=np.__version__,seeds=[SEEDS[0],SEEDS[-1]],warm=WARM,updates=STEPS,
                prompts_per_test=NTEST,grp=G,lr=LR,eps=EPS,features=FEATURE,
                fits=len(SEEDS)*len(out)*2*len(ARMS),panels=out)


def main():
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--raw',type=Path,help="Write per-seed files here")
    args=parser.parse_args()
    records = [
        measure([1], "Enumerate lag assignments", "시차 배치 전수 계산", assignment),
        measure([2], "Recalculate six filters", "채택 규칙 6개 재계산", csc),
        measure([3,4,5], "Binary policy · 128 matched seeds", "이진 정책 · 시드 128쌍",
                lambda:single(args.raw)),
    ]
    print(json.dumps(dict(code_sha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                          python=python_version(), records=records,
                          total_fits=sum(r.get('fits',0) for r in records)),
                     ensure_ascii=False, allow_nan=False, separators=(",",":")))


if __name__ == "__main__":
    main()
