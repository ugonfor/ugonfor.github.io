"""A pre-replay sufficient test. Inputs are Q(u), gain and gate weights only.
The scope ends at raw gate scores. An FP32 dot assumption is explicit.
"""
import math,csv,torch,json
from block import Block,rows,DATA,REVS,rms,bf,route,changed,write_csv,F,K,W,T
from holdout import second_rows
S=2**21
def cliptest(a):
    assert torch.equal(bf(a),a)
    x=a.abs()
    assert bool(((x==0)|((x>=2**-45)&(x<=64))).all())

def certificate(stored,gamma,gate):
    # u itself is deliberately absent. The closed cell includes both midpoints.
    cliptest(stored)
    cliptest(gamma)
    cliptest(gate)
    supported=stored.ne(0).all(-1)  # no guarantee for cells touching signed zero
    mid=lambda sign:(stored+torch.nextafter(stored.bfloat16(),torch.tensor(sign*torch.inf,dtype=torch.bfloat16)).float())*0.5
    l=mid(-1).masked_fill(stored==0,0)
    h=mid(1).masked_fill(stored==0,0)
    y,z=bf(l*gamma),bf(h*gamma)
    lower,upper=torch.minimum(y,z),torch.maximum(y,z)
    cliptest(lower)
    cliptest(upper)
    nominal=bf(stored*gamma)
    cliptest(nominal)
    # Bound all products on an outward-rounded 2^-21 grid. Each matrix
    # multiplication below acts on integer-valued doubles. Every possible
    # partial sum fits the binary64 exact-integer range, checked BEFORE GEMM.
    lo=torch.floor(lower.double()*S)
    hi=torch.ceil(upper.double()*S)
    peak=torch.maximum(lo.abs(),hi.abs())
    scaled=gate.double().T*S
    w=scaled.trunc()
    spare=(scaled!=w).double()
    wp,wn=w.clamp_min(0),w.clamp_max(0)
    assert W==2048 and int(peak.max())*W < 2**53
    budget=int(peak.sum(-1).max())*int((w.abs()+spare).max())
    assert budget < 2**53,budget
    err=peak@spare
    ab=peak@(w.abs()+spare)
    low=lo@wp+hi@wn-err
    high=hi@wp+lo@wn+err
    # A binary32 dot with at most 2048 roundings along a term has
    # gamma_2048 = 1/8191. Integer ceiling preserves a closed bound.
    du=torch.div(ab.long()+8190,8191,rounding_mode='floor').double()
    assert ((du*8191>=ab)&(du>=0)).all()
    low=(low-du)/(S*S)
    high=(high+du)/(S*S)
    initial=F.linear(nominal,gate)
    picks=initial.topk(K).indices
    mask=torch.zeros_like(initial,dtype=torch.bool).scatter_(1,picks,True)
    inside=low.masked_fill(~mask,torch.inf).amin(-1)
    outside=high.masked_fill(mask,-torch.inf).amax(-1)
    margin=inside-outside
    assert (low<=initial.double()).all() and (initial.double()<=high).all()
    return dict(certified=(inside>outside)&supported,supported=supported,slack=margin,lo=low,hi=high,
                initial=initial,lower=lower,upper=upper,cell_lo=l,cell_hi=h)

def panel(step,ids):
    m=Block(step,ids)
    x=bf(m.res)
    u=rms(x,1.)
    c=certificate(bf(u),m.scale,m.gate)
    # Nothing from this point can influence the decision above.
    assert ((c['cell_lo']<=u)&(u<=c['cell_hi'])).all()
    alt=bf(u*m.scale)
    assert ((c['lower']<=alt)&(alt<=c['upper'])).all()
    other=F.linear(alt,m.gate)
    assert ((c['lo']<=other.double())&(other.double()<=c['hi'])).all()
    orig=c['initial']
    top=lambda x:x.topk(K).indices.sort(-1).values
    raw=changed(top(orig),top(other))
    actual=changed(route(orig)[0],route(other)[0])
    # The guard asserts a pre-softmax property. Test the extra softmax step too.
    assert torch.equal(raw,actual)
    assert torch.equal(top(orig),route(orig)[0]) and torch.equal(top(other),route(other)[0])
    assert not (c['certified']&raw).any()
    gap=orig.topk(K+1).values
    cols=dict(certified=c['certified'].int(),supported=c['supported'].int(),gap=gap[:,K-1]-gap[:,K],slack=c['slack'],switched=raw.int())
    arrays={k:v.tolist() for k,v in cols.items()}
    return [{k:r[i] for k,r in arrays.items()} for i in range(len(u))]

@torch.no_grad()
def main():
    records=[]
    summary=[]
    ids,_=rows()
    for step in [*REVS,'Second']:
        if step=='Second':
            tests=[]
            for _,other in second_rows():
                tests.extend(panel('Release',other))
            check='holdout.csv'
        else:
            tests=panel(step,ids)
            check='positions-'+step+'.csv'
        with (DATA/check).open() as f:source=list(csv.DictReader(f))
        assert len(tests)==len(source)
        for j,(v,z) in enumerate(zip(tests,source)):
            assert v['switched']==int(z['rms' if step=='Second' else 'rms_swap'])
            records.append(dict(panel=step,block=j//T,position=j%T,**v))
        n=len(tests)
        safe=sum(v['certified'] for v in tests)
        swapped=sum(v['switched'] for v in tests)
        summary.append(dict(panel=step,n=n,certified=safe,abstained=n-safe,
                   unsupported=sum(1-v['supported'] for v in tests),switches=swapped,uncertified_but_unchanged=n-safe-swapped,
                   switched_inside=sum(v['certified']*v['switched'] for v in tests)))
        print(summary[-1],flush=True)
    write_csv('precheck.csv',records)
    write_csv('precheck-summary.csv',summary)
if __name__=='__main__':main()
