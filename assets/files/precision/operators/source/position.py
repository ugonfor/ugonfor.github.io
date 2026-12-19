"""Investigate every rare FP32 switch and run a second test without a Q,K input cast."""
import json,torch,math
from block import (Block, DATA, CACHE, F, T, B, W, scores, rotary, bf, route, changed, vec,
                   rms, write_csv, Tokenizer)
from holdout import second_rows

def case(m,q,k,j,tok,ids,source,variant):
    def detailed(mode,offset):
        a=scores(*rotary(q,k,offset,mode))
        p=a.softmax(-1)
        if mode!='fp64':
            g=m.after(p)
        else:
            h=(p@m.v.double()).transpose(1,2).contiguous().reshape(B,T,W)
            res=vec(m.x.double()+F.linear(h,m.att['o_proj'].double()))
            g=F.linear(rms(res,m.scale.double()),m.gate.double())
        pair=g[j].topk(9)
        return dict(expert8=int(pair.indices[7]),expert9=int(pair.indices[8]),
                    score8=float(pair.values[7]),score9=float(pair.values[8]),
                    gap=float(pair.values[7]-pair.values[8]))
    return dict(variant=variant,source_index=int(source.flatten()[j]),position=j%T,
              prefix=tok.decode(ids[j//T,:j%T+1].tolist()),
              values={f'{mode}_{pos}':detailed(mode,pos) for mode in ['fp32','fp64'] for pos in [0,2048]})

@torch.no_grad()
def investigate():
    tok=Tokenizer.from_file(str(CACHE/'tokenizer.json'))
    samples=[]
    stats=[]
    for b,(idx,ids) in enumerate(second_rows()):
        m=Block('Release',ids)
        for variant,q,k in [('bf_inputs',bf(m.q),bf(m.k)),('float_inputs',m.q,m.k)]:
            def rt(offset):
                a=scores(*rotary(q,k,offset,'fp32'))
                g=m.after(a.softmax(-1))
                return route(g)
            x,t,_=rt(0)
            y,u,_=rt(2048)
            d=changed(x,y)
            for j in d.nonzero().flatten().tolist():
                samples.append(case(m,q,k,j,tok,ids,idx,variant))
            stats.append(dict(panel=b,variant=variant,n=B*T,ties=int((t|u).sum()),changed=int(d.sum())))
    write_csv('fp32-shifts.csv',stats)
    (DATA/'fp32-cases.json').write_text(json.dumps(samples,indent=2)+'\n')
    print(len(samples),'cases')
if __name__=='__main__':investigate()
