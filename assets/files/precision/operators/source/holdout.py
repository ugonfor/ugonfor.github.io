"""A second panel at the released checkpoint. Exclude all 129 tokens per primary block."""
import json,torch,statistics
from block import (CACHE,DATA,B,T,K,Block,Tokenizer,write_csv,rotary,bf,route,scores,F,changed,EPS,rel,norm,rms)

def second_rows():
    raw=(CACHE/'input.txt').read_bytes()
    tok=Tokenizer.from_file(str(CACHE/'tokenizer.json'))
    a=torch.tensor(tok.encode(raw[len(raw)*9//10:].decode(),add_special_tokens=False).ids)
    j=torch.linspace(0,len(a)-129,16).long()
    used=torch.zeros(len(a),dtype=torch.bool)
    used[j[:,None]+torch.arange(T+1)]=True
    for b in range(15):
        idx=j[b]+129+torch.arange(B*T).reshape(B,T)
        assert not used[idx].any() and int(idx.max())<int(j[b+1])
        used[idx]=True
        yield idx,a[idx]

@torch.no_grad()
def evaluate():
    records=[]
    for j,(idx,ids) in enumerate(second_rows()):
        m=Block('Release',ids,experts=True)
        x=bf(m.res)
        u=rms(x,1.)
        a=F.linear(bf(bf(u)*m.scale),m.gate)
        b=F.linear(bf(u*m.scale),m.gate)
        pa,ta,_=route(a)
        pb,tb,_=route(b)
        def change(mode):
            def rt(delta):
                att=scores(*rotary(bf(m.q),bf(m.k),delta,mode)).softmax(-1)
                return route(m.after(att))
            x0,t0,_=rt(0)
            x1,t1,_=rt(2048)
            return changed(x0,x1),t0|t1
        f,tf=change('fp32')
        h,th=change('full_bf')
        g=m.logits
        p,t,prob=route(g)
        q,v,prob2=route(bf(g))
        swapped=changed(p,q)
        margin=g.topk(K+1).values
        top,runner=margin[:,K-1],margin[:,K]
        assert torch.equal(t,top==runner)
        assert torch.equal(v,bf(top)==bf(runner)) and not (swapped&~v).any()
        out=m.sparse_output(m.hidden,p,prob)
        outq=m.sparse_output(m.hidden,q,prob2)
        # Same-sized batched calculation for the counterfactual mask.
        maskonly=m.sparse_output(m.hidden,q,prob)
        cols=dict(token=ids.flatten(),source_index=idx.flatten(),rms=changed(pa,pb),rms_tie=ta|tb,
                  rope32=f,rope32_tie=tf,rope_bf=h,rope_bf_tie=th,
                  score8=top,score9=runner,base_tie=t,cast_tie=v,swap=swapped,
                  expert_relative=rel(outq,out),mask_relative=rel(maskonly,out),
                  block_relative=rel(outq+m.res,out+m.res))
        arrays={k:z.tolist() for k,z in cols.items()}
        records.extend(dict(block=j*B+i//T,position=i%T,**{k:int(a[i]) if type(a[i])==bool else a[i] for k,a in arrays.items()}) for i in range(B*T))
        print(j,'swapped',int(swapped.sum()),'cumulative',len(records),flush=True)
    write_csv('holdout.csv',records)
    summary={k:sum(v[k] for v in records) for k in ['rms','rms_tie','rope32','rope32_tie','rope_bf','rope_bf_tie','base_tie','cast_tie','swap']}
    for k in ['expert_relative','mask_relative','block_relative']:
        for t in (0,1):
            summary[k+str(t)]=statistics.median(r[k] for r in records if r['swap']==t)
    summary.update(n=len(records),blocks=B*15,swap_blocks=len({r['block'] for r in records if r['swap']}))
    (DATA/'holdout.json').write_text(json.dumps(summary,indent=2,allow_nan=False)+'\n')
    print(summary)
if __name__=='__main__':evaluate()
