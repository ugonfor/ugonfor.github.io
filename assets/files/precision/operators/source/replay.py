"""Compare individual storage boundaries at the same 2,048 positions per checkpoint."""
import json, sys, platform, math
import torch, transformers
from block import (B,T,H,K,W,EPS,D,bf,vec,norm,rel,angle,rows,write_csv,rms,rotary,scores,
                   route,changed,Block,F,DATA,REVS,CACHE)
from fetch import fetch
from pathlib import Path
Q=torch.bfloat16
def aslist(x):return x.reshape(-1).tolist()
def count(x):return int(x.sum())
def pct(x,p=.5):return float(torch.quantile(x.flatten().double(),p))

def eval_rms(m,cols):
    # One post-attention residual, stored in BF16 for both paths.
    x=m.res.bfloat16()
    gain=m.scale.bfloat16()
    eps=EPS
    ref=rms(x.double(),gain.double())
    gate64=m.gate.double()
    rank=F.linear(ref,gate64).topk(K+1)
    boundary=rank.indices[:,K-1:K+1]
    # Fix the same upstream vector, even if a competing expert would move.
    v=(gate64[boundary[:,0]]-gate64[boundary[:,1]]).bfloat16()
    xd=x.double().requires_grad_()
    grad_ref,=torch.autograd.grad((rms(xd,gain.double())*v.double()).sum(),xd)
    def evaluate(early):
        z=x.detach().requires_grad_()
        u=z.float()
        u=u*torch.rsqrt(u.square().mean(-1,keepdim=True)+eps)
        y=(u.bfloat16()*gain) if early else (u*gain.float()).bfloat16()
        grad,=torch.autograd.grad(y,z,v)
        return y.detach().float(),grad.detach().float()
    early,ge=evaluate(True)
    late,gl=evaluate(False)
    assert torch.equal(early,bf(bf(rms(x.float(),1.))*gain.float()))
    assert torch.equal(late,bf(rms(x.float(),gain.float())))
    # Keep product, softmax, top-k in FP32 after the tested RMSNorm boundary.
    a,b=F.linear(early,m.gate),F.linear(late,m.gate)
    first,ta,_=route(a)
    second,tb,_=route(b)
    truth=rank.indices[:,:K].sort(-1).values
    swap=changed(first,second)
    e1,e2=rel(early,ref),rel(late,ref)
    t1,t2=angle(ge,grad_ref),angle(gl,grad_ref)
    mask=early!=late
    # Sufficient margin using the largest observed score perturbation.
    eps_score=(a.double()-b.double()).abs().amax(-1)
    gap=a.topk(K+1).values
    safe=(gap[:,K-1].double()-gap[:,K].double())>2*eps_score
    assert not (safe&swap).any()
    cols.update(rms_diff_coordinates=mask.sum(-1),rms_early_rel=e1,rms_late_rel=e2,
                rms_early_angle=t1,rms_late_angle=t2,rms_swap=swap,
                rms_tie=ta|tb,rms_early_vs64=changed(first,truth),rms_late_vs64=changed(second,truth),
                rms_gap_guard=safe)
    return dict(components=count(mask),total=mask.numel(),rows=count(mask.any(-1)),
                early_rel=pct(e1),late_rel=pct(e2),early_turn=pct(t1),late_turn=pct(t2),
                grad_equal=count((ge==gl).all(-1)),early_route64=count(changed(first,truth)),
                late_route64=count(changed(second,truth)),swap=count(swap),strict_swap=count(swap&~ta&~tb),
                safe=count(safe),late_closer=count(e2<e1),late_equal=count(e2==e1))

def eval_router(m,cols,experts=False):
    g=m.logits
    s,i=g.topk(K+1)
    p,t,prob=route(g)
    q,u,altered=route(bf(g))
    a,b=s[:,K-1],s[:,K]
    new=(bf(a)==bf(b))&(a>b)
    swap=changed(p,q)
    # Do not silently count any tie at the FP32 softmax as a cast effect.
    assert torch.equal(t,a==b) and torch.equal(u,bf(a)==bf(b))
    assert torch.equal(p[~t],i[:,:K].sort(-1).values[~t])
    assert not (swap&~u).any()
    # Deterministic first/last ID tie policy changes only legal winners.
    low=bf(g).argsort(descending=True,stable=True)[:,:K].sort(-1).values
    high=(63-bf(g).flip(dims=[1]).argsort(descending=True,stable=True)[:,:K]).sort(-1).values
    assert torch.equal(changed(low,high),u)
    replay=q.clone()
    replay[u]=p[u]
    assert torch.equal(replay,p)
    guard=(a.double()-b.double()) > 2*(bf(g).double()-g.double()).abs().amax(-1)
    assert not (guard&swap).any()
    cols.update(expert8=i[:,K-1],expert9=i[:,K],score8=a,score9=b,bf8=bf(a),bf9=bf(b),
                gate_tie_new=new,gate_swap=swap,gate_low=changed(p,low),gate_high=changed(p,high),
                gate_guard=guard,gate_base_tie=t)
    summary=dict(ties=count(new),pre=count(t),swaps=count(swap),low=count(changed(p,low)),
        high=count(changed(p,high)),gap50=pct(a-b),gap01=pct(a-b,.01),
        stable=count(~u),guard=count(guard),fallback=count(changed(replay,p)))
    if experts:
        base=m.sparse_output(m.hidden,p,prob)
        shifted=m.sparse_output(m.hidden,q,altered)
        # Re-use the original probabilities, re-evaluate only the changed rows.
        selected=base.clone()
        selected[swap]=m.sparse_output(m.hidden[swap],q[swap],prob[swap])
        full=rel(shifted,base)
        resid=rel(shifted+m.res,base+m.res)
        in_mask=rel(selected,base)
        assert torch.equal(in_mask[~swap],torch.zeros_like(in_mask[~swap]))
        cols.update(moe_delta=full,block_delta=resid,mask_delta=in_mask,
                    original_route=[' '.join(map(str,row)) for row in p.tolist()],
                    cast_route=[' '.join(map(str,row)) for row in q.tolist()])
        summary.update(expert_same50=pct(full[~swap]),expert_swap50=pct(full[swap]),
                       expert_swap_max=float(full[swap].max()),mask_swap50=pct(in_mask[swap]),
                       residual_same50=pct(resid[~swap]),residual_swap50=pct(resid[swap]),
                       residual_swap_max=float(resid[swap].max()))
    return summary

def eval_rope(m,cols,full):
    # Identical inputs representable in both BF16 and FP32. All downstream
    # work from scores onward uses FP32, except FP64 score/attention control.
    q,k=bf(m.q),bf(m.k)
    summary=[]
    for mode in (['fp64','fp32','table_bf','out_bf','full_bf','ids_bf'] if full else ['fp32','full_bf']):
        def compute(s):
            qr,kr=rotary(q,k,s,mode)
            a=scores(qr,kr)
            return a,a.softmax(-1),norm(qr.double())/norm(q.double())
        a0,p0,l0=compute(0)
        top0,tie0,_=route(m.after(p0))
        for shift in ([1,128,256,512,1024,2048,3968] if full else [2048]):
            a,p,l=compute(shift)
            top,tie,_=route(m.after(p))
            delta=changed(top0,top)
            tv=(p.double()-p0.double()).abs().sum(-1)/2
            # Count only changes for unique winners on both sides.
            w0=a0.topk(2).values
            w=a.topk(2).values
            ok=(w0[...,0]>w0[...,1])&(w[...,0]>w[...,1])
            arg=(a.argmax(-1)!=a0.argmax(-1))&ok
            stat=dict(checkpoint=m.step,mode=mode,offset=shift,head_rows=tv.numel(),
                      top_unique=count(ok),top_switch=count(arg),tv50=pct(tv),tv99=pct(tv,.99),
                      tvmax=float(tv.max()),norm99=pct((l-1).abs(),.99),routes=count(delta),
                      strict_routes=count(delta&~tie0&~tie),ties=count(tie0|tie))
            if shift==2048 and mode in ['fp32','full_bf']:
                cols[mode+'_rope_tv']=tv.mean(1).flatten()
                cols[mode+'_rope_top']=arg.sum(1).flatten()
                cols[mode+'_rope_routes']=delta
                cols[mode+'_rope_tie']=tie0|tie
            summary.append(stat)
    return summary

def run(step,ids):
    full=step=='Release'
    m=Block(step,ids,experts=full)
    cols=dict(token_id=ids.flatten())
    with torch.no_grad():
        router=eval_router(m,cols,full)
        rope=eval_rope(m,cols,full)
    ns=eval_rms(m,cols)
    print(step,'RMS',ns,flush=True)
    print(step,'router',router,flush=True)
    print(step,'RoPE',next(v for v in rope if v['mode']=='full_bf' and v['offset']==2048),flush=True)
    arrays={k:(aslist(v) if type(v)==torch.Tensor else v) for k,v in cols.items()}
    assert all(len(v)==B*T for v in arrays.values())
    records=[dict(checkpoint=step,block=i//T,position=i%T,**{k:int(v[i]) if type(v[i])==bool else v[i] for k,v in arrays.items()}) for i in range(B*T)]
    write_csv('positions-'+step+'.csv',records)
    with torch.no_grad():
        native=m.check_hf(ids)
    print(step,'HF',native,flush=True)
    return dict(rms=ns,router=router,native=native),rope

if __name__=='__main__':
    ids,_=rows()
    def one(step):
        stats,rope=run(step,ids)
        (DATA/('block-'+step+'.json')).write_text(json.dumps(dict(stats=stats,rope=rope),allow_nan=False,indent=2)+'\n')
    if sys.argv[1:]!=['merge']:
        fetch(sys.argv[1:] or REVS)
        for step in (sys.argv[1:] or ['Release',*list(REVS)[:-1]]):one(step)
    if all((DATA/('block-'+s+'.json')).exists() for s in REVS):
        steps={s:json.loads((DATA/('block-'+s+'.json')).read_text()) for s in REVS}
        write_csv('rope.csv',[r for i in steps.values() for r in i['rope']])
        wide=[]
        for s,i in steps.items():
            record=dict(checkpoint=s)
            for task,values in i['stats'].items():
                record.update({task+'_'+k:v for k,v in values.items()})
            wide.append(record)
        write_csv('operators.csv',[{k:r.get(k,'') for k in wide[-1]} for r in wide])
