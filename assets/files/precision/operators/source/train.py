"""Controlled AdamW experiment. FP32 math and moments in all arms, separate model reads."""
from pathlib import Path
import csv, hashlib, json, math, time, sys
import torch
from torch import nn
from torch.nn import functional as F
from fetch import CACHE, DATA, TEXT_HASH

torch.set_num_threads(2)
torch.use_deterministic_algorithms(True)
W, H, D, L, B, V, STEPS = 96, 3, 2, 64, 16, 65, 1200
SEEDS = range(5)
RATES = (3e-4, 3e-5)
PRIMARY = ('master','writeback','fp32')
EXTRA = ('gain_only','matrix_only')
ARMS = PRIMARY + EXTRA
CHECKS = [0,1,2,5,10,25,50,100,200,400,600,800,1000,1200]
def bf(v):return v.bfloat16().float()

def corpus():
    raw=(CACHE/'input.txt').read_bytes()
    assert hashlib.sha256(raw).hexdigest()==TEXT_HASH
    tokens={b:i for i,b in enumerate(sorted(set(raw)))}
    assert len(tokens)==V
    a=torch.tensor([tokens[b] for b in raw],dtype=torch.long)
    tr,te=a[:len(a)*9//10],a[len(a)*9//10:]
    idx=torch.linspace(0,len(te)-L-1,128).long()
    return tr,te[idx[:,None]+torch.arange(L+1)],te.unfold(0,L+1,L)

class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.norm=nn.RMSNorm(W,eps=1e-5)
        self.qkv=nn.Linear(W,3*W,bias=False)
        self.proj=nn.Linear(W,W,bias=False)
        self.ff=nn.Sequential(nn.RMSNorm(W,eps=1e-5),nn.Linear(W,W*4,bias=False),nn.GELU(),nn.Linear(W*4,W,bias=False))

    def forward(self,x):
        b,t,d=x.shape
        q,k,v=self.qkv(self.norm(x)).view(b,t,3,H,W//H).permute(2,0,3,1,4)
        a=F.scaled_dot_product_attention(q,k,v,is_causal=True)
        x=x+self.proj(a.transpose(1,2).reshape(b,t,d))
        return x+self.ff(x)

class Model(nn.Module):
    def __init__(self):
        super().__init__()
        self.tok=nn.Embedding(V,W)
        self.pos=nn.Embedding(L,W)
        self.layers=nn.Sequential(*[Block() for _ in range(D)],nn.RMSNorm(W,eps=1e-5))
        self.head=nn.Linear(W,V,bias=False)
        for p in self.parameters():
            if p.ndim==2:nn.init.normal_(p,std=.02)

    def forward(self,a):
        h=self.tok(a[:,:-1])+self.pos.weight[None]
        return F.cross_entropy(self.head(self.layers(h)).flatten(0,1),a[:,1:].flatten())

@torch.no_grad()
def evaluate(m,rows):
    return sum(float(m(a))*len(a) for a in rows.split(64))/len(rows)

def flat(seq):return torch.cat([p.detach().flatten() for p in seq])

def turn(a,b):
    a=a.double()
    b=b.double()
    if not a.norm() or not b.norm():return None
    return math.degrees(math.acos(float(((a@b)/(a.norm()*b.norm())).clamp(-1,1))))

def run(seed,rate,arm,tr,dev,test,trace=None):
    torch.manual_seed(seed)
    m=Model()
    # A shared flat initial state, exactly representable in BF16, including the FP32 arm.
    state=nn.Parameter(bf(flat(m.parameters())))
    gain=torch.cat([torch.full((p.numel(),),p.ndim==1) for p in m.parameters()])
    assert int(gain.sum())==W*(D*2+1)
    opts=dict(lr=rate,weight_decay=.1,betas=(.9,.999),eps=1e-8,foreach=False,fused=False)
    opt=torch.optim.AdamW([state],**opts)
    idx=torch.randint(0,len(tr)-L,(STEPS,B),generator=torch.Generator().manual_seed(20261219+seed))
    starts=idx[:,:,None]+torch.arange(L+1)
    records=[]
    # set_data points all model parameters at views of the same read vector
    def load_read():
        read=state.detach().clone() if arm=='fp32' else bf(state.detach())
        nn.utils.vector_to_parameters(read,m.parameters())
        return read
    read=load_read()
    init=read.clone()
    gain_indices=gain.nonzero().flatten()
    for s in range(STEPS+1):
        if s in CHECKS:
            row=dict(seed=seed,lr=rate,arm=arm,step=s,n=state.numel(),
                probe_nll=evaluate(m,dev),test_nll=evaluate(m,test) if s==STEPS else None,
                rms_gain_moved=int((read[gain]!=init[gain]).sum()),
                rms_gain_total=int(gain.sum()),read_motion=float((read-init).norm()),
                retained_residual=float((state.detach()-read).norm()))
            if s:
                row.update(metrics)
            records.append(row)
        if s==STEPS:break
        m.zero_grad(set_to_none=True)
        loss=m(tr[starts[s]])
        loss.backward()
        state.grad=flat([p.grad for p in m.parameters()])
        sample=s+1 in CHECKS
        if sample: old=state.detach().clone()
        opt.step()
        with torch.no_grad():
            if trace is not None:
                assert arm=='writeback'
                # Observe the proposed coefficient before each persistent BF16 store.
                proposed=state[gain_indices]
                assert (last_one:=read[gain_indices]).eq(1.).all()
                trace.append(dict(seed=seed,lr=rate,step=s+1,n=gain_indices.numel(),
                    nonzero_grad=int((state.grad[gain_indices]!=0).sum()),
                    nonzero_proposal=int((proposed!=last_one).sum()),
                    min_gamma=float(proposed.min()),max_gamma=float(proposed.max()),
                    changed_after_cast=int((bf(proposed)!=last_one).sum())))
            if sample:proposal=state-old
            if arm=='writeback':state.copy_(bf(state))
            if arm=='gain_only':state.copy_(torch.where(gain,state,bf(state)))
            if arm=='matrix_only':state.copy_(torch.where(gain,bf(state),state))
            last,read=read,load_read()
            if sample:
                applied=read-last
                nz=proposal!=0
                metrics=dict(nonzero=int(nz.sum()),unchanged=int((nz&(applied==0)).sum()),
                    delta_deg=turn(proposal,applied),norm_proposal=float(proposal.norm()),
                    norm_applied=float(applied.norm()),gain_nonzero=int((nz&gain).sum()),
                    gain_unchanged=int((nz&gain&(applied==0)).sum()),
                    train_nll=float(loss.detach()))
    return records

def run_seed(seed,tr,dev,test,extra=False):
    dest=DATA/'runs'/f'{"extra" if extra else "run"}-{seed}.json'
    records=[]
    for lr in RATES:
        for arm in (EXTRA if extra else PRIMARY):
            t=time.time()
            rows=run(seed,lr,arm,tr,dev,test)
            print(seed,lr,arm,round(time.time()-t,2),rows[-1]['test_nll'],rows[-1]['rms_gain_moved'],flush=True)
            records.extend(rows)
    dest.write_text(json.dumps(records,indent=2,allow_nan=False)+'\n')

def assemble():
    parts=['run','extra'] if all((DATA/'runs'/f'extra-{s}.json').exists() for s in SEEDS) else ['run']
    rows=sum((json.loads((DATA/'runs'/f'{part}-{s}.json').read_text()) for s in SEEDS for part in parts),[])
    narms=len({r['arm'] for r in rows})
    for s in SEEDS:
        for r in RATES:
            pair=[v for v in rows if v['lr']==r and v['seed']==s and v['step']==1 and v['arm']!='fp32']
            assert len(pair)==narms-1
            for name in ['probe_nll','norm_proposal','norm_applied','delta_deg','unchanged']:
                assert len({p[name] for p in pair})==1,(name,pair)
    assert len(rows)==len(RATES)*narms*len(SEEDS)*len(CHECKS)
    assert narms in (len(PRIMARY),len(ARMS))
    with (DATA/'adam-training.csv').open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=rows[-1].keys())
        w.writeheader()
        w.writerows(rows)

if __name__=='__main__':
    (DATA/'runs').mkdir(parents=True,exist_ok=True)
    if sys.argv[1:]==['merge']:
        assemble()
    else:
        tr,dev,test=corpus()
        print('train chars, probe targets, full evaluation targets',len(tr),len(dev)*L,len(test)*L,flush=True)
        extra='--extra' in sys.argv
        for seed in (list(map(int,[v for v in sys.argv[1:] if v!='--extra'])) or SEEDS):
            if not extra:run_seed(seed,tr,dev,test)
            if extra or not sys.argv[1:]:run_seed(seed,tr,dev,test,True)
        if not sys.argv[1:]:assemble()
