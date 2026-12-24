"""Rollout scheduling notebook. Python 3.12.12 with numpy==2.4.3.
Run python3 run.py > replay.json. Add --raw DIRECTORY for per-seed data. Timing and start dates will vary.
Figures 9 through 12 need prepared/ from the reproduction archive.
Use --synthetic-only for figures 1 through 8 with no prepared data.
This code recomputes the CSC masks and trains small policies. It does NOT train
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

# Event simulation and learning with variable answer length, no rejected jobs.
Q_SEEDS = tuple(range(81200,81456))
Q_WAVES, Q_TEST = 12, 2048
Q_RULES = ("fifo","long","short")
Q_LENGTH = np.repeat([2,8],32)
Q_MASK = np.arange(8)[None,:] < Q_LENGTH[:,None]


def signed_tokens(rng, shape):
    """Represent choices in correct/incorrect coordinates without changing logits.

    For sign y in {-1,+1}, P(correct) = sigmoid(w @ (y*x)). Coupled uniform
    draws therefore sample the same policy as ordinary Bernoulli draws.
    """
    x=rng.standard_normal((*shape,FEATURE))
    return x*np.where(x.sum(-1,keepdims=True)>0,1.,-1.)


def warm_start(rng):
    w=signed_tokens(rng,(96,)).sum(0)
    return 2*w/np.linalg.norm(w)


def q_wave(rng):
    arrivals=np.tile(np.repeat(np.arange(1,5),8),2)
    arrivals[32:]+=2
    return (arrivals,rng.permutation(64),signed_tokens(rng,(64,8)),rng.random((64,G,8)))


def service_order(arrival, ties, rule):
    """Release at integer virtual ticks. One update takes one tick."""
    n=len(arrival)
    priority={'fifo':np.zeros(64), 'long':8-Q_LENGTH, 'short':Q_LENGTH-2}[rule]
    key=priority*1000+arrival*64+ties
    pending=np.ones_like(arrival,dtype=bool)
    order=[]
    rows=np.arange(n)[:,None]
    for tick in range(1,17):
        ready=(arrival<=tick)&pending
        assert np.all(ready.sum(axis=1)>=4)
        idx=np.where(ready,key,np.inf).argsort(axis=1)[:,:4]
        assert ready[rows,idx].all()
        pending[rows,idx]=False
        order.append(idx)
    assert not pending.any()
    return np.stack(order,axis=1)


def conditional_gradients(old,p,active,x):
    """Exact expected token-clipped and fresh gradients for each group.

    Tokens are independent given the prompt. a=1 denotes a correct token.
    R=1 iff all tokens are correct. Under the behaviour policy let s=P(R=1).
    For an answer of reward R, E[R-mean|R]=(1-1/G)*(R-s). Split the
    distribution into success, correct token in a failure and wrong token.
    Their masses are s, old-s and 1-old. Clipping uses the sign of R-s.
    """
    s=np.prod(np.where(active,old,1.),axis=-1,keepdims=True)
    new=np.prod(np.where(active,p,1.),axis=-1,keepdims=True)
    yes=p/old
    no=(1-p)/(1-old)
    pos=(1-s)*yes*(1-p)*(yes<=1+EPS)
    correct_failure=(old-s)*yes*(1-p)*(yes>=1-EPS)
    wrong=(1-old)*no*p*(no>=1-EPS)
    weight=(1-1/G)*active/active.sum(-1,keepdims=True)
    old_c=weight*s*(pos-correct_failure+wrong)
    fresh_c=weight*new*(1-p)
    return (np.einsum("nji,njid->njd",old_c,x),
            np.einsum("nji,njid->njd",fresh_c,x))


def q_step(x,u,active,source,w):
    logit=lambda a: np.einsum("ni,njti->njt",a,x)
    z0,z1=logit(source),logit(w)
    old,p=1/(1+np.exp(-z0)),1/(1+np.exp(-z1))
    assert old.min()>0 and old.max()<1
    act=u<old[:,:,None,:]
    use=active[:,:,None,:]
    length=active.sum(-1)
    r=(act | ~use).all(-1).astype(float)
    adv=(r-r.mean(-1,keepdims=True))[...,None]
    ratio=np.where(act,(p/old)[:,:,None,:],((1-p)/(1-old))[:,:,None,:])
    cut=((adv>0)&(ratio>1+EPS))|((adv<0)&(ratio<1-EPS))
    weights=np.where(use&~cut,ratio*adv*(act-p[:,:,None,:]),0.).mean(2)
    grad=np.einsum("njt,njtd->nd",weights/length[...,None],x)/4
    clip=(cut&use).sum((2,3))*100/(G*length)
    kl=np.logaddexp(0.,z1)-np.logaddexp(0.,z0)+old*(z0-z1)
    seq_kl=(active*kl).sum(-1)
    assert kl.min()>-1e-12
    g,f=conditional_gradients(old,p,active,x)
    err2=((g-f)**2).sum(-1)
    norm2=(f**2).sum(-1)
    return w+LR*grad, (seq_kl,clip,err2,norm2)


def population(w):
    # Independence of token inputs gives exact greedy sequence accuracy.
    cos=w.sum(1)/(np.linalg.norm(w,axis=1)*np.sqrt(FEATURE))
    hit=1-np.arccos(np.clip(cos,-1,1))/np.pi
    return 100*np.stack([hit**2,hit**8],axis=1)


def q_test(weights,rngs):
    totals={k:[] for k in weights}
    for length in (2,8):
        sums={k:np.zeros(len(rngs)) for k in weights}
        for _ in range(Q_TEST//128):
            test=np.stack([signed_tokens(rng,(128,length)) for rng in rngs])
            for k,w in weights.items():
                score=np.einsum('njti,ni->njt',test,w)
                sums[k]+=(score>0).all(-1).sum(1)
        for k,v in sums.items():
            totals[k].append(100*v/Q_TEST)
    return {k:np.stack(pair,axis=1) for k,pair in totals.items()}


def queue(archive=None):
    rngs=[np.random.default_rng(i) for i in Q_SEEDS]
    n=len(rngs)
    rows=np.arange(n)[:,None]
    w0=np.stack([warm_start(r) for r in rngs])
    keys=[mode+'_'+rule for mode in ('lag','fresh') for rule in Q_RULES]
    weights={k:w0.copy() for k in keys}
    # Accumulate by response length: jobs, lag, sequence KL, clipping,
    # squared expectation error, squared fresh gradient norm.
    logs={k:np.zeros((n,2,6)) for k in keys}
    lengths={r:np.zeros((16,2),dtype=int) for r in Q_RULES}
    traces={}
    path={k:[population(w0).mean(0).round(6).tolist()] for k in keys}
    for wave in range(Q_WAVES):
        arrival,ties,features,coins=(np.stack(v) for v in zip(*(q_wave(r) for r in rngs)))
        if not wave:traces=dict(seed=Q_SEEDS[0],arrival=arrival[0].tolist(),ties=ties[0].tolist())
        for rule in Q_RULES:
            order=service_order(arrival,ties,rule)
            if not wave:traces[rule]=order[0].tolist()
            snap=weights['lag_'+rule].copy()
            for step in range(16):
                idx=order[:,step]
                x,u,mask=features[rows,idx],coins[rows,idx],Q_MASK[idx]
                types=Q_LENGTH[idx][...,None]==np.array([2,8])
                lengths[rule][step]+=types.sum((0,1))
                for mode in ('lag','fresh'):
                    name=mode+'_'+rule
                    w=weights[name]
                    source=snap if mode=='lag' else w
                    weights[name],diag=q_step(x,u,mask,source,w)
                    if mode=='fresh':
                        assert abs(diag[0]).max()<1e-12 and not diag[1].any()
                        assert diag[2].max()<1e-22
                    ones=np.ones_like(idx)
                    lag=step if mode=='lag' else 0
                    stats=np.stack((ones,ones*lag,*diag),axis=-1)
                    logs[name]+=np.einsum("njt,nji->nti",types,stats)
        for k,w in weights.items():
            path[k].append(population(w).mean(0).round(6).tolist())
    for counts in lengths.values():
        assert (counts.sum(1)==4*n*Q_WAVES).all()
        assert (counts.sum(0)==32*n*Q_WAVES).all()
    test=q_test(weights,rngs)
    indices=np.random.default_rng(903114).integers(0,n,(20000,n))
    raw,arms,samples={},{},{}
    for name,w in weights.items():
        s=logs[name]
        assert np.all(s[:,:,0]==32*Q_WAVES)
        assert np.all(s[:,:,1].sum(1)==(480*Q_WAVES if name.startswith('lag') else 0))
        hit=population(w)
        assert abs((hit-test[name]).mean(0)).max()<.25
        metrics={'macro':hit.mean(1),'test':test[name].mean(1)}
        for j,label in enumerate(['short','long']):
            metrics[label]=hit[:,j]
            metrics[label+'_test']=test[name][:,j]
            for i,cat in enumerate(['lag','kl','clip'],1):
                metrics[label+'_'+cat]=s[:,j,i]/s[:,j,0]
            metrics[label+'_err']=100*np.sqrt(s[:,j,4]/s[:,j,5])
        samples[name]=metrics
        arms[name]=dict(summary={k:summarize(v,indices) for k,v in metrics.items()},curve=path[name])
        raw[name]=dict(samples={k:v.round(12).tolist() for k,v in metrics.items()},
                       final_weights=w.round(14).tolist(),diagnostics=s.tolist())
    delta={}
    for rule in ['long','short']:
        for mode in ['lag','fresh','interaction']:
            contrasts={}
            for k in samples['lag_fifo']:
                d=lambda m: samples[m+'_'+rule][k]-samples[m+'_fifo'][k]
                v=d(mode) if mode!='interaction' else d('lag')-d('fresh')
                contrasts[k]=dict(ci=summarize(v,indices),wins=int((v>0).sum()),ties=int((v==0).sum()))
            delta[mode+'_'+rule]=contrasts
    if archive:
        Path(archive).mkdir(exist_ok=True,parents=True)
        (Path(archive)/'queue-seeds.json').write_text(json.dumps(dict(seeds=Q_SEEDS,results=raw),
                            allow_nan=False,separators=(",",":"))+"\n")
    return dict(numpy=np.__version__,seeds=[Q_SEEDS[0],Q_SEEDS[-1]],waves=Q_WAVES,updates=16*Q_WAVES,
                test_per_length=Q_TEST,grp=G,lr=LR,eps=EPS,fits=len(Q_SEEDS)*len(keys),
                trace=traces,lag_length={k:v.tolist() for k,v in lengths.items()},arms=arms,delta=delta)

# Exact counterexample for token weighting with an all-correct reward.
def token_example():
    # A correct token gets probability q under the sampler and p under
    # the current policy. All token outputs are independent. No clipping
    # is triggered by the ratios below. Sum out every answer for L<=12.
    q,p=.65,.70
    assert 1-EPS < (1-p)/(1-q) < p/q < 1+EPS
    outcomes=[]
    for length in range(1,13):
        # First token's logit. The zero columns cancel other coordinates.
        identity=np.zeros((1,1,length,1))
        identity[0,0,0,0]=1
        src=np.full((1,1,length),q)
        cur=np.full_like(src,p)
        estimated,fresh=conditional_gradients(src,cur,np.ones_like(src,dtype=bool),identity)
        direct=0.
        for answer in range(1<<length):
            k=answer.bit_count()
            prob=q**k*(1-q)**(length-k)
            mean_adv=(1-1/G)*(int(k==length)-q**length)
            ratio_score=p/q*(1-p) if answer&1 else -(1-p)/(1-q)*p
            direct+=prob*mean_adv*ratio_score/length
        analytic=(q/p)**(length-1)
        assert abs(direct-estimated.item())<1e-14
        assert abs(direct/fresh.item()-analytic)<1e-11
        outcomes.append(dict(length=length,strings=1<<length,token=direct,
                             fresh=fresh.item(),relative=100*analytic))
    return dict(sampler=q,current=p,epsilon=EPS,group=G,outcomes=outcomes,
                strings=sum(x['strings'] for x in outcomes))

# Fixed Qwen3.5-0.8B features. See extract/features.py in the reproduction archive.
R_SEEDS=tuple(range(92500,92628))
R_PATHS=('cpu','cross','recomputed')
R_TRAIN,R_TEST=1024,512


def cached(directory):
    folder=Path(directory)
    source=(folder/'prompts.json').read_bytes()
    prompts=json.loads(source)
    ids=set()
    for i,(typ,split,y,prompt) in enumerate(prompts):
        left,right=[int(x.split()[-1]) for x in prompt.splitlines()[1:3]]
        pair=tuple(sorted([left,right]))
        assert left!=right and (left>right)==y and pair not in ids
        ids.add(pair)
        assert len(str(left))==len(str(right))==(8 if typ else 2)
        assert not typ or left//1000==right//1000
        assert typ==i//1536 and (split=='train')==(i%1536<R_TRAIN)
    labels=np.array([row[2] for row in prompts]).reshape((2,R_TRAIN+R_TEST))
    assert (labels[:,:R_TRAIN].sum(1)==R_TRAIN//2).all()
    assert (labels[:,R_TRAIN:].sum(1)==R_TEST//2).all()
    info={}
    values=[]
    for kind in ['cpu','mps']:
        meta=json.loads((folder/(kind+'.json')).read_text())
        binary=folder/(kind+'.npy')
        assert meta['device']==kind and meta['prompt_sha256']==sha256(source).hexdigest()
        assert meta['file_sha256']==sha256(binary.read_bytes()).hexdigest()
        v=np.load(binary,allow_pickle=False).astype(float)
        assert v.shape==(2,1536,129) and np.isfinite(v).all()
        values.append(v)
        info[kind]=meta
    for field in ['model','revision','tokens','ids_sha256','script_sha256']:
        assert info['cpu'][field]==info['mps'][field]
    features=np.stack(values)
    base=features[:,:,:,0].copy()
    centered=features[:,:,:,1:]-features[0,:,:R_TRAIN,1:].mean((0,1))
    norm=np.sqrt((centered[0,:,:R_TRAIN,:]**2).sum(-1).mean()/FEATURE)
    features[:,:,:,1:]=centered/norm
    features[:,:,:,0]=1.
    return features,base,labels,info


def readout_jobs(seed):
    rng=np.random.default_rng(seed)
    # Four prompts of each type on every step, sampled without replacement.
    n=WARM+STEPS
    indices=np.stack([rng.permutation(R_TRAIN)[:4*n].reshape(n,4) for _ in (0,1)],axis=-1)
    ids=indices.transpose(0,2,1).reshape(n,8)
    _,u,lags,mask=make_jobs(rng)
    return ids,u,lags,mask


def bin_kl(z,v):
    return np.logaddexp(0.,v)-np.logaddexp(0.,z)+(z-v)/(1+np.exp(-z))


def readout_step(x,y,coins,actor,old_cpu,learner,keep,control):
    """Rollout probabilities are logged exactly except in the recompute control."""
    denom=old_cpu if control else actor
    a=(coins<1/(1+np.exp(-actor[...,None]))).astype(float)
    reward=(a==y[...,None]).astype(float)
    adv=reward-reward.mean(2,keepdims=True)
    def logp(logit):return -np.logaddexp(0.,(1-2*a)*logit[...,None])
    ratio=np.exp(logp(learner)-logp(denom))
    clip=((adv>0)&(ratio>1+EPS))|((adv<0)&(ratio<1-EPS))
    s=np.where(clip,0.,ratio*adv*(a-1/(1+np.exp(-learner[...,None])))).mean(2)
    grad=np.einsum('ni,nij->nj',s*keep,x)/4
    # These three KL measurements do not add. The middle policy uses
    # the CPU path evaluated at exactly the behaviour readout weights.
    diag=[bin_kl(actor,learner),bin_kl(actor,old_cpu),bin_kl(old_cpu,learner),
          100*clip.mean(2),100*((actor>0)!=(old_cpu>0))]
    assert np.isfinite(grad).all() and min(np.min(a) for a in diag)>-1e-12
    return LR*grad,np.stack(diag,axis=2)


def readout_fit(path,arm,tape,cache):
    x,z,y=cache
    n=len(R_SEEDS)
    ix=np.arange(n)[:,None]
    typ=(np.arange(8)>=4).astype(int)
    ids,coins,lags,masks=tape
    j=ARMS.index(arm)
    src=0 if path=='cpu' else 1
    history=np.zeros((WARM+STEPS+1,n,129))
    accum=np.zeros((n,5))
    for t in range(WARM+STEPS):
        key=ids[:,t]
        ages=lags[:,j,t]
        chosen=masks[:,j,t]
        old=history[t-ages,ix]
        f=x[0,typ,key]
        off=z[0,typ,key]
        old_cpu=off+np.einsum('njd,njd->nj',f,old)
        current=off+np.einsum('njd,nd->nj',f,history[t])
        actor=old_cpu if not src else z[src,typ,key]+np.einsum('njd,njd->nj',x[src,typ,key],old)
        update,diag=readout_step(f,y[typ,key],coins[:,t],actor,old_cpu,current,chosen,path=='recomputed')
        history[t+1]=history[t]+update
        if t>=WARM:accum+=(diag*chosen[:,:,None]).sum(1)
    final=history[-1]
    diag=accum/(STEPS*4)
    assert np.isfinite(final).all()
    if path=='cpu':assert np.max(abs(diag[:,1]))<1e-12 and not diag[:,4].any()
    def predictions(k):
        return np.einsum("nf,ijf->nij",final,x[k,:,R_TRAIN:])+z[k,:,R_TRAIN:]>0
    pred=predictions(0)
    alt=predictions(1)
    gold=y[:,R_TRAIN:]
    hit=(pred==gold)
    top=100*(pred!=alt).mean((1,2))
    scores=100*hit.mean(2)
    selected=masks[:,j,WARM:]
    slow=selected[:,:,4:].sum((1,2))
    lag=(lags[:,j,WARM:]*selected).sum((1,2))/(STEPS*4)
    metrics=dict(macro=scores.mean(1),short=scores[:,0],long=scores[:,1],slow_n=slow,
                 mean_lag=lag,total_kl=diag[:,0],path_kl=diag[:,1],lag_kl=diag[:,2],
                 clip_pct=diag[:,3],path_flip=diag[:,4],test_flip=top,
                 mps_test=100*(alt==gold).mean((1,2)))
    return metrics,hit,final


def paired_resampling():
    """Shared paired resamples, with 512 draws within each evaluation type."""
    rng=np.random.default_rng(390134)
    weights=lambda n:rng.multinomial(n,np.full(n,1/n),size=5000).astype(float)/n
    return weights(len(R_SEEDS)),[weights(R_TEST),weights(R_TEST)]


def readout(directory,archive=None):
    x,base,y,sources=cached(directory)
    tape=tuple(np.stack(v) for v in zip(*(readout_jobs(i) for i in R_SEEDS)))
    unit=np.random.default_rng(31303).integers(0,len(R_SEEDS),(20000,len(R_SEEDS)))
    seed_draws,test_draws=paired_resampling()
    baseline=[]
    for kind in (0,1):
        a,b=base[:,kind,R_TRAIN:]
        label=y[kind,R_TRAIN:]
        p=lambda z:1/(1+np.exp(-z))
        baseline.append(dict(cpu_acc=float(100*((a>0)==label).mean()),
            mps_acc=float(100*((b>0)==label).mean()),
            flips=int(((a>0)!=(b>0)).sum()),
            probability_gap_pp=float(100*abs(p(a)-p(b)).mean()),
            kl=float(bin_kl(b,a).mean())))
    raw,arms,samples,boot,stats={},{},{},{},{}
    for path in R_PATHS:
        for arm in ARMS:
            key=path+'_'+arm
            item,hit,w=readout_fit(path,arm,tape,(x,base,y))
            samples[key]=hit
            stats[key]=item
            arms[key]={k:summarize(v,unit) for k,v in item.items()}
            draws=[]
            for k in (0,1):
                trials=seed_draws@hit[:,k,:].astype(float)
                draws.append(100*(trials*test_draws[k]).sum(1))
            boot[key]=np.stack(draws,axis=1)
            raw[key]=dict(samples={k:v.round(13).tolist() for k,v in item.items()},
                          weights=w.round(14).tolist(),
                          test_hits=[np.packbits(row).tobytes().hex() for row in hit])
    delta={}
    def contrast(name,terms):
        rows={}
        draw=sum(boot[k]*coeff for k,coeff in terms)
        for cat in ('macro','short','long'):
            v=sum(stats[k][cat]*coeff for k,coeff in terms)
            w=draw.mean(1) if cat=='macro' else draw[:,int(cat=='long')]
            rows[cat]=dict(ci=summarize(v,unit),
                          joint=[round(float(a),6) for a in np.quantile(w,[.025,.975])],
                          wins=int((v>0).sum()),ties=int((v==0).sum()))
        delta[name]=rows
    for path in R_PATHS:
        for left,right in [('random','cap'),('permuted','cap'),('quota','cap'),
                           ('quota','random'),('random','permuted')]:
            a,b=path+'_'+left,path+'_'+right
            contrast(a+'-'+b,[(a,1),(b,-1)])
    for arm in ARMS:
        for one,two in [('cross','cpu'),('recomputed','cross')]:
            a,b=one+'_'+arm,two+'_'+arm
            contrast(a+'-'+b,[(a,1),(b,-1)])
    contrast('interaction',[('cross_random',1),('cross_cap',-1),
                            ('cpu_random',-1),('cpu_cap',1)])
    if archive:
        Path(archive).mkdir(exist_ok=True,parents=True)
        (Path(archive)/'readout-seeds.json').write_text(json.dumps(dict(seeds=R_SEEDS,results=raw),
                        allow_nan=False,separators=(",",":"))+"\n")
    return dict(numpy=np.__version__,seeds=[R_SEEDS[0],R_SEEDS[-1]],warm=WARM,updates=STEPS,
                train_per_type=R_TRAIN,test_per_type=R_TEST,grp=G,lr=LR,eps=EPS,
                fits=len(R_SEEDS)*len(arms),inputs=sources,baseline=baseline,arms=arms,delta=delta)

# Controlled adaptation of ICML 2026 GAS, equations (7)–(8), two levels.
C_SEEDS=tuple(range(95000,95128))
C_POLICIES=('balanced','ucb','blend','window50','shuffle','sum_norm')


def curriculum_random(seed):
    rng=np.random.default_rng(seed)
    jobs=np.stack([rng.permutation(1024)[:512].reshape(128,4) for _ in range(2)])
    coins=rng.random((2,128,4,8))
    first=rng.integers(2)
    order=rng.permutation(np.arange(2,128))
    return jobs,coins,first,order


def curriculum_fit(rule,x,base,y,tape,prior=None):
    jobs,coins,first,order=tape
    n=len(first)
    idx=np.arange(n)
    weights=np.zeros((n,129))
    counts=np.zeros((n,2),dtype=np.int64)
    successes=np.zeros((n,2))
    window=50 if rule=='window50' else 100
    sizes=np.zeros((n,2,window))
    trace=np.zeros((n,128),dtype=np.int8)
    norms=np.zeros((n,128))
    rewards=np.zeros((n,128),dtype=np.int16)
    example=[]
    reversals=np.zeros(n,dtype=int)
    for step in range(128):
        if step<2 or rule=='balanced':
            selected=first if step%2==0 else 1-first
        elif rule=='shuffle':
            selected=prior[idx,order[:,step-2]]
        else:
            ucb=successes/counts+np.sqrt(np.log(step)/counts)
            recent=sizes.sum(-1)/np.minimum(counts,window)
            scale=recent.sum(1,keepdims=True) if rule=='sum_norm' else recent.max(1,keepdims=True)
            norm=np.divide(recent,scale,out=np.zeros_like(recent),where=scale>0)
            values=ucb if rule=='ucb' else .7*ucb+.3*norm
            selected=np.where(values[:,0]==values[:,1],first,values[:,1]>values[:,0]).astype(int)
            if rule=='blend':
                reversals+=(ucb[idx,selected]<ucb.max(1))
                example.append(dict(step=step+1,counts=counts[0].tolist(),
                             ucb=ucb[0].tolist(),strength=norm[0].tolist(),score=values[0].tolist(),
                             decision=int(selected[0])))
        trace[:,step]=selected
        turn=counts[idx,selected]
        prompts=jobs[idx,selected,turn]
        u=coins[idx,selected,turn]
        feat=x[selected[:,None],prompts]
        original=base[selected[:,None],prompts]
        labels=y[selected[:,None],prompts]
        logit=original+np.einsum('nij,nj->ni',feat,weights)
        p=1/(1+np.exp(-logit))
        actions=(u<p[:,:,None]).astype(float)
        r=(actions==labels[:,:,None]).astype(float)
        adv=r-r.mean(2,keepdims=True)
        # Synchronous PPO ratio is 1. No term is clipped on this single step.
        factor=(adv*(actions-p[:,:,None])).mean(2)
        grad=np.einsum('ni,nij->nj',factor,feat)/4
        magnitude=np.linalg.norm(grad,axis=1)
        weights+=LR*grad
        counts[idx,selected]+=1
        successes[idx,selected]+=r.mean((1,2))
        sizes[idx,selected,turn%window]=magnitude
        norms[:,step]=magnitude
        rewards[:,step]=r.sum((1,2))
    assert np.all(counts.sum(1)==128) and np.all(counts>=1)
    if rule=='balanced':assert (counts==64).all()
    if rule=='shuffle':assert (prior.sum(1)==trace.sum(1)).all()
    pred=np.einsum('nf,ijf->nij',weights,x[:,R_TRAIN:])+base[:,R_TRAIN:]>0
    hit=pred==y[:,R_TRAIN:]
    return weights,hit,trace,norms,rewards,example,reversals


def curriculum(directory,archive=None):
    x,base,y,_=cached(directory)
    tape=tuple(np.stack(v) for v in zip(*(curriculum_random(i) for i in C_SEEDS)))
    seeds=np.random.default_rng(5330).integers(0,len(C_SEEDS),(20000,len(C_SEEDS)))
    sdraw,pdraw=paired_resampling()
    raw,report,points,boot={},{},{},{}
    prior=None
    for rule in C_POLICIES:
        w,hit,trace,norms,rewards,example,reversals=curriculum_fit(rule,x[0],base[0],y,tape,prior)
        if rule=='blend':
            prior=trace.copy()
            demo=example
            override=reversals.copy()
        scores=100*hit.mean(2)
        metrics=dict(short=scores[:,0],long=scores[:,1],macro=scores.mean(1),n_long=trace.sum(1))
        points[rule]=metrics
        boot[rule]=np.stack([100*((sdraw@hit[:,j,:].astype(float))*pdraw[j]).sum(1)
                             for j in (0,1)],axis=1)
        report[rule]={k:summarize(v,seeds) for k,v in metrics.items()}
        report[rule]['range_long']=[int(trace.sum(1).min()),int(trace.sum(1).max())]
        report[rule]['long_by_step']=trace.sum(0).tolist()
        raw[rule]=dict(choices=trace.tolist(),norms=norms.tolist(),successes=rewards.tolist(),
                       weights=w.round(14).tolist(),
                       test_hits=[np.packbits(row).tobytes().hex() for row in hit])
    diffs={}
    for a,b in [('blend','ucb'),('blend','balanced'),('blend','shuffle'),
                ('window50','blend'),('sum_norm','blend'),('ucb','balanced')]:
        rows={}
        for field in ['macro','long','short','n_long']:
            v=points[a][field]-points[b][field]
            d=dict(ci=summarize(v,seeds),wins=int((v>0).sum()),ties=int((v==0).sum()))
            if field!='n_long':
                m=boot[a]-boot[b]
                j=m.mean(1) if field=='macro' else m[:,int(field=='long')]
                d['joint']=np.quantile(j,[.025,.975]).round(6).tolist()
            rows[field]=d
        diffs[a+'-'+b]=rows
    if archive:
        Path(archive).mkdir(exist_ok=True,parents=True)
        obj=dict(seeds=C_SEEDS,results=raw,example=demo)
        (Path(archive)/'curriculum-seeds.json').write_text(json.dumps(obj,allow_nan=False,separators=(",",":"))+"\n")
    return dict(numpy=np.__version__,seeds=[C_SEEDS[0],C_SEEDS[-1]],updates=128,grp=G,lr=LR,
                fits=len(C_SEEDS)*len(C_POLICIES),arms=report,delta=diffs,
                reversals=int(override.sum()),first_seed=demo,sample_choices=prior[0].tolist())


def main():
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--raw',type=Path,help="Write per-seed files here")
    parser.add_argument('--prepared',type=Path,default=Path(__file__).resolve().parent/'prepared',
                        help="Frozen outputs from the reproduction archive")
    parser.add_argument('--synthetic-only',action='store_true',help="Run only figures 1 through 8")
    args=parser.parse_args()
    if not args.synthetic_only and not (args.prepared/'cpu.npy').is_file():
        parser.error("Extract the reproduction archive with prepared/ or use --synthetic-only")
    records = [
        measure([1], "Enumerate lag assignments", "시차 배치 전수 계산", assignment),
        measure([2], "Recalculate six filters", "채택 규칙 6개 재계산", csc),
        measure([3,4,5], "Binary policy · 128 matched seeds", "이진 정책 · 시드 128쌍",
                lambda:single(args.raw)),
        measure([6,7], "Response priority · 256 matched seeds", "응답 우선순위 · 시드 256쌍",
                lambda:queue(args.raw)),
        measure([8], "Exact token gradients", "토큰별 기대 기울기 전수 계산", token_example),
    ]
    if not args.synthetic_only:
        records.append(measure([9,10], "Frozen Qwen readout · 128 matched seeds",
                       "Qwen 출력층 · 시드 128쌍",lambda:readout(args.prepared,args.raw)))
        records.append(measure([11,12], "Difficulty selection · 128 matched seeds",
                       "난이도 선택 · 시드 128쌍",lambda:curriculum(args.prepared,args.raw)))
    print(json.dumps(dict(code_sha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                          python=python_version(), records=records,
                          total_fits=sum(r.get('fits',0) for r in records)),
                     ensure_ascii=False, allow_nan=False, separators=(",",":")))


if __name__ == "__main__":
    main()
