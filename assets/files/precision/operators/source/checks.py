"""Small implementation checks. The symbolic inputs here never include a trained network."""
import csv,math,struct,json,platform
from fractions import Fraction as R
import z3 as z
import torch
from fetch import DATA

F=z.Float32()
B=z.FPSort(8,8)
rn=z.RNE()
def f(x):
    u=struct.unpack('>I',struct.pack('>f',float(x)))[0]
    return z.fpBVToFP(z.BitVecVal(u,32),F)
def bf(v):return z.fpToFP(rn,v,B)
def up(v):return z.fpToFP(rn,v,F)
def r32(x):return struct.unpack('>f',struct.pack('>f',x))[0]
summary={'z3':z.get_version_string(),'torch':str(torch.__version__),'queries':{}}
def query(name,proposition,want):
    s=z.Solver()
    s.set(timeout=60000)
    s.add(proposition)
    r=str(s.check())
    print(name,r,flush=True)
    summary['queries'][name]=r
    assert r==want,(name,want,r)

def examples():
    # Fixed FP32 result of rsqrt and multiplication. No transcendental axioms.
    x=torch.tensor([1.,3.])
    a=x*torch.rsqrt(x.square().mean()+1e-5)
    gain=torch.tensor(1.125,dtype=torch.bfloat16)
    e=(a.bfloat16()*gain).float()
    l=(a*gain.float()).bfloat16().float()
    assert e[1]!=l[1]
    u,w=f(a[1]),f(gain)
    early=z.fpMul(rn,bf(u),bf(w))
    late=bf(z.fpMul(rn,u,w))
    query('rms_two_outputs',z.And(early!=late,up(early)==f(e[1]),up(late)==f(l[1])),'sat')
    summary['rms']=dict(x=x.tolist(),u=a.tolist(),weight=float(gain),early=e.tolist(),late=l.tolist())
    # Rotate the same basis vector on each side. Freeze the table as stored.
    c,s=(float(fn(torch.tensor(1.)).bfloat16()) for fn in (torch.cos,torch.sin))
    normsq=c*c+s*s
    length=z.fpAdd(rn,z.fpMul(rn,f(c),f(c)),z.fpMul(rn,f(s),f(s)))
    query('rope_stored_table',z.And(length!=f(1.),length==f(normsq)),'sat')
    summary['rope']=dict(cos=c,sin=s,dot0=1.,dot1=normsq)
    row=next(v for v in csv.DictReader((DATA/'positions-Release.csv').open()) if v['block']=='4' and v['position']=='58')
    a,b=f(row['score8']),f(row['score9'])
    query('router_example',z.And(z.fpGT(a,b),z.fpEQ(bf(a),bf(b)),up(bf(a))==f(row['bf8'])),'sat')
    summary['router']={k:row[k] for k in ['block','position','score8','score9','expert8','expert9','bf8','bf9','moe_delta','block_delta']}
    a,b=z.FPs('a b',F)
    finite=lambda x:z.Not(z.Or(z.fpIsNaN(x),z.fpIsInf(x)))
    query('strict_inversion_after_rne',z.And(finite(a),finite(b),z.fpGT(a,b),z.fpLT(bf(a),bf(b))),'unsat')
    # Unit BF16 Voronoi cell, with both ties rounding to the even significand 1.
    query('unit_cell_escape',z.And(z.fpGEQ(a,f(511/512)),z.fpLEQ(a,f(257/256)),bf(a)!=bf(f(1.))),'unsat')
    v=z.FP('v',B)
    query('normal_bf16_decay_change',z.And(z.fpIsNormal(v),bf(z.fpMul(rn,up(v),f(1.-3e-4*.1)))!=v),'unsat')

def adam():
    # True zero gradients (not None) and zero initial moments isolate decoupled decay.
    trace=[]
    for dtype in (torch.float32,torch.bfloat16):
        p=torch.nn.Parameter(torch.tensor([1.],dtype=dtype))
        opt=torch.optim.AdamW([p],lr=3e-4,weight_decay=.1,foreach=False,fused=False)
        p.grad=torch.zeros_like(p)
        for i in range(1201):
            if i%10==0 or i in [1,64,65,66]:
                trace.append(dict(dtype=str(dtype),step=i,value=float(p.detach()),read=float(p.detach().bfloat16())))
            if i<1200:opt.step()
        if dtype==torch.bfloat16:assert float(p.detach())==1
    with (DATA/'adam-decay.csv').open('w',newline='') as fd:
        w=csv.DictWriter(fd,fieldnames=trace[0].keys())
        w.writeheader()
        w.writerows(trace)
    summary['decay']={v['dtype']:v for v in trace if v['step']==1200}
    # Exact rational evaluation of C_t squared, max weighted Cauchy bound.
    # a_j=.1*.9^j/(1-.9^t), b_j=.001*.999^j/(1-.999^t).
    r=R(9,10)
    s=R(999,1000)
    rt=st=vt=R(1)
    coeff=(1-r)**2/(1-s)
    v=r*r/s
    cs=[]
    for t in range(1,1201):
        rt*=r
        st*=s
        vt*=v
        c2=coeff*(1-st)/(1-rt)**2*(1-vt)/(1-v)
        assert c2<R(608,100)**2
        cs.append(c2)
    bound=R(3,10000)*(R(1,10)+R(608,100))
    assert bound<R(1,512)
    summary['adam_bound']=dict(last=1200,maxC=math.sqrt(max(cs)),step_max=cs.index(max(cs))+1,certified_delta=float(bound),half_gap=1/512)
    with (DATA/'adam-bound.csv').open('w',newline='') as fd:
        w=csv.writer(fd)
        w.writerow(['step','max_normalized_update_bound','max_abs_motion_at_unit'])
        for i,c2 in enumerate(cs):
            w.writerow([i+1,math.sqrt(c2),3e-4*(.1+math.sqrt(c2))])
if __name__=='__main__':
    DATA.mkdir(exist_ok=True)
    examples()
    adam()
    (DATA/'checks.json').write_text(json.dumps(summary,indent=2,allow_nan=False)+'\n')
    print(summary['adam_bound'],flush=True)
