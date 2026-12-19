"""A first-block replay. No pickle or model-defined code is loaded from the network."""
import torch, math, csv, json, os
import torch.nn.functional as F
from tokenizers import Tokenizer
from fetch import CACHE, DATA, assets, P, digest, TEXT_HASH, REVS

torch.set_num_threads(2)
torch.use_deterministic_algorithms(True)
B,T,W,H,K,EPS=16,128,2048,16,8,1e-5
D=W//H
def bf(x):return x.bfloat16().float()
def vec(x):return x.flatten(0,1)
def ashead(x):return x.reshape(B,T,H,D).transpose(1,2)
def norm(x):return x.norm(dim=-1)
def rel(y,ref):return norm(y.double()-ref.double())/norm(ref.double())
def angle(a,b):
    a=a.double()/norm(a.double()).unsqueeze(-1)
    b=b.double()/norm(b.double()).unsqueeze(-1)
    return torch.rad2deg(2*torch.atan2(norm(a-b),norm(a+b)))

def write_csv(filename,rows):
    with (DATA/filename).open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

def rows():
    raw=(CACHE/'input.txt').read_bytes()
    assert digest(CACHE/'input.txt')==TEXT_HASH
    tok=Tokenizer.from_file(str(CACHE/'tokenizer.json'))
    ids=torch.tensor(tok.encode(raw[len(raw)*9//10:].decode(),add_special_tokens=False).ids)
    j=torch.linspace(0,len(ids)-129,B).long()
    assert int(j.diff().min())>128
    return ids[j[:,None]+torch.arange(T)],tok

def load(step,experts=False):
    meta,_=assets(step,experts)
    mappings={}
    weights={}
    for name,(f,lo,hi,dt,shape) in meta.items():
        assert dt=='BF16'
        if f not in mappings:
            mappings[f]=torch.from_file(str(f),shared=False,size=f.stat().st_size//2,dtype=torch.bfloat16)
        arr=mappings[f][lo//2:hi//2].view(*shape)
        key='embed' if name=='model.embed_tokens.weight' else name.removeprefix(P).removesuffix('.weight')
        weights[key]=arr
    return weights

def rms(x,weight):
    return (x*torch.rsqrt(x.square().mean(-1,keepdim=True)+EPS))*weight

def rotate(x,c,s):
    v,w=x.chunk(2,-1)
    return x*c+torch.cat([-w,v],dim=-1)*s

def rotary(q,k,offset=0,mode='fp32'):
    # mode=full_bf is the eager BF16 cosine table, multiplies and sum.
    # mode=ids_bf is an explicitly constructed negative control.
    dtype=torch.float64 if mode=='fp64' else torch.float32
    p=torch.arange(T,dtype=dtype)+offset
    if mode=='ids_bf':p=bf(p)
    frequency=1/(10000.**(torch.arange(0,D,2,dtype=dtype)/D))
    phase=torch.outer(p,frequency).repeat(1,2)
    c,s=phase.cos(),phase.sin()
    if mode in ('table_bf','full_bf'):
        c,s=bf(c),bf(s)
    if mode=='full_bf':
        return tuple(rotate(x.bfloat16(),c.bfloat16(),s.bfloat16()).float() for x in (q,k))
    out=tuple(rotate(x.to(dtype),c,s) for x in (q,k))
    return tuple(bf(x) for x in out) if mode=='out_bf' else out

def scores(q,k):
    a=(q@k.transpose(-1,-2))/math.sqrt(D)
    mask=torch.ones(T,T,dtype=torch.bool).triu(1)
    return a.masked_fill_(mask,-torch.inf)

def route(logits):
    # The reference order of operations in Transformers v4.57.6.
    prob=logits.float().softmax(-1)
    values,indices=prob.topk(K+1)
    top=prob.topk(K).indices.sort(-1).values
    tie=values[:,K-1]==values[:,K]
    return top,tie,prob

def changed(a,b):return (a!=b).any(-1)

class Block:
    def __init__(self,step,ids,experts=False):
        self.step=step
        self.w=load(step,experts)
        self.x=self.w['embed'][ids].float()
        self.gate=self.w['mlp.gate'].float()
        self.scale=self.w['post_attention_layernorm'].float()
        self.att={k.removeprefix('self_attn.'):v.float() for k,v in self.w.items() if k.startswith('self_attn.')}
        self.input=rms(self.x,self.w['input_layernorm'].float())
        def proj(n):return F.linear(self.input,self.att[n+'_proj'])
        self.q=ashead(rms(proj('q'),self.att['q_norm']))
        self.k=ashead(rms(proj('k'),self.att['k_norm']))
        self.v=ashead(proj('v'))
        self.attn=scores(*rotary(self.q,self.k)).softmax(-1)
        self.res=self.post(self.attn)
        self.hidden=rms(self.res,self.scale)
        self.logits=F.linear(self.hidden,self.gate)
        assert self.logits.shape==(B*T,64) and torch.isfinite(self.logits).all()

    def post(self,attn):
        h=(attn.float()@self.v).transpose(1,2).contiguous().reshape(B,T,W)
        return vec(self.x+F.linear(h,self.att['o_proj']))

    def after(self,attn):
        return F.linear(rms(self.post(attn),self.scale),self.gate)

    def check_hf(self,ids):
        from transformers.models.olmoe.modeling_olmoe import OlmoeRMSNorm,OlmoeRotaryEmbedding,OlmoeAttention,OlmoeConfig
        config=OlmoeConfig.from_pretrained(str(CACHE/self.step),local_files_only=True)
        assert (config.rms_norm_eps,config.num_experts_per_tok,config.num_experts,config.num_attention_heads)==(EPS,K,64,H)
        assert config.clip_qkv is None and not config.norm_topk_prob
        att=OlmoeAttention(config,0).eval()
        att.load_state_dict({k+'.weight':v for k,v in self.att.items()})
        pos=OlmoeRotaryEmbedding(config)
        def nr(x,w):
            m=OlmoeRMSNorm(W,EPS).to(x.dtype)
            m.weight.copy_(w)
            return m(x)
        pmask=torch.full((T,T),-torch.inf).triu(1)[None,None].expand(B,1,T,T)
        checks={}
        for dtype in (torch.float32,torch.bfloat16):
            x=self.w['embed'][ids].to(dtype)
            h=nr(x,self.w['input_layernorm'])
            emb=pos(x,torch.arange(T)[None,:])
            o=att.to(dtype)(h,attention_mask=pmask.to(dtype),position_embeddings=emb)[0]
            hidden=nr(x+o,self.scale)
            g=F.linear(vec(hidden),self.gate.to(dtype))
            assert torch.isfinite(g).all()
            if dtype==torch.float32:
                checks['hf_max_error']=float((g-self.logits).abs().max())
                assert torch.equal(self.logits,g),checks
            else:
                ref=route(self.logits)
                alt=route(g)
                checks['hf_bf16_route_diff']=int(changed(ref[0],alt[0]).sum())
                checks['hf_bf16_boundary_ties']=int(alt[1].sum())
        return checks

    def sparse_output(self,h,indices,p):
        # Only the selected expert weights enter the sum, no top-k renormalization.
        o=torch.zeros_like(h)
        for i in range(64):
            idx=(indices==i).any(-1).nonzero().flatten()
            if not len(idx):continue
            def project(y,key):
                return F.linear(y,self.w[f'mlp.experts.{i}.{key}_proj'].float())
            x=h[idx]
            z=project(F.silu(project(x,'gate'))*project(x,'up'),'down')
            o[idx]+=p[idx,i,None]*z
        return o

if __name__=='__main__':
    ids,_=rows()
    with torch.no_grad():
        b=Block('Release',ids,True)
        print(b.logits.shape,b.logits.std(),b.check_hf(ids))
