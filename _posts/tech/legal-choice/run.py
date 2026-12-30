"""Local text-only inference, A/B and full-vocabulary scores. No network or training."""
from pathlib import Path
import os,sys,json,hashlib,platform,time,datetime,importlib.metadata
from collections import defaultdict
from design import MODELS,check,toline
from score import results

HERE=Path(__file__).resolve().parent
def sha(f):
    with f.open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()
def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds')
def locate(key):
    name,rev,_=MODELS[key]
    roots=[]
    if os.getenv('LOCAL_WEIGHTS'):roots.append(Path(os.environ['LOCAL_WEIGHTS'])/name/rev)
    roots.append(Path(os.getenv('HF_HUB_CACHE',Path.home()/'.cache/huggingface/hub'))/('models--'+name.replace('/','--'))/'snapshots'/rev)
    for r in roots:
        if r.is_dir() and (r/'config.json').exists() and list(r.glob('*.safetensors')):return r
    raise FileNotFoundError(f'Provide the pinned snapshot of {name} on disk.')
def measure(spec,dest):
    begin=time.perf_counter()
    key=spec['id']; params=spec['params']; repo,rev,label=MODELS[key]; root=locate(key)
    meta=dict(start=now(),id=key,repository=repo,revision=rev,seed=1729,python=platform.python_version(),
              packages={n:importlib.metadata.version(n) for n in ['mlx','mlx-metal','mlx-vlm','tokenizers','transformers','numpy']},
              host=platform.system()+' '+platform.release()+' '+platform.machine(),protocol=params,device='Apple M4',gpus=1)
    assert params['repo']==repo and params['revision']==rev
    assert all(sha(HERE/name)==h for name,h in params['inputs'].items())
    cases=check()
    assert ''.join(map(toline,cases))==(HERE/'prompts.jsonl').read_text()
    dest.mkdir(exist_ok=True,parents=True); target=dest/(key+'.jsonl'); out=dest/(key+'.json')
    if out.exists() or target.exists(): raise FileExistsError(f'Use an empty directory for {key}.')
    import mlx.core as mx
    from mlx_vlm import load
    from mlx_vlm.prompt_utils import apply_chat_template
    mx.random.seed(1729); mx.set_cache_limit(512*1024**2)
    assert mx.default_device()==mx.gpu
    model,proc=load(str(root),trust_remote_code=False)
    model.eval()
    tk=proc.tokenizer if hasattr(proc,'tokenizer') else proc
    encode=lambda x:tk.encode(x,add_special_tokens=False)
    A,B=[encode(k) for k in 'AB']
    assert len(A)==len(B)==1 and A!=B
    A,B=A[0],B[0]
    meta.update(action_tokens=[A,B],embedding_storage=str(model.language_model.model.embed_tokens.weight.dtype),
                template='mlx_vlm.apply_chat_template, num_images=0, enable_thinking=False, add_generation_prompt=True, then encode(add_special_tokens=False)')
    bins=defaultdict(list)
    for i,q in enumerate(cases):
        x=apply_chat_template(proc,model.config,q['text'],num_images=0,enable_thinking=False)
        ids=encode(x)
        assert q['text'] in x and tk.decode([A])=='A' and tk.decode([B])=='B'
        if not i:meta.update(wrapped_example=x,first_ids=ids)
        bins[len(ids)].append((q,ids))
    meta['length_counts']={str(k):len(v) for k,v in sorted(bins.items())}
    w=params['batch_max']
    chunks=[v[j:j+w] for n,v in sorted(bins.items()) for j in range(0,len(v),w)]
    raw=[]; done=0
    print(key,len(cases),'inputs,',len(chunks),'batches, lengths',min(bins),max(bins),file=sys.stderr,flush=True)
    meta['batches']=len(chunks)
    times=[]
    with target.open('x',encoding='utf8') as f:
        for j,batch in enumerate(chunks):
            tt=time.perf_counter()
            ids=mx.array([r[1] for r in batch],dtype=mx.int32)
            z=model.language_model(ids,logits_to_keep=1).logits[:,-1,:].astype(mx.float32)
            hi=mx.max(z,axis=-1);best=mx.argmax(z,axis=-1)
            count=mx.sum(z==hi[:,None],axis=-1)
            vals=mx.stack([z[:,A],z[:,B],hi,mx.logsumexp(z,axis=-1),best.astype(mx.float32),count.astype(mx.float32)],axis=1).tolist()
            assert len(vals)==len(batch)
            times.append(time.perf_counter()-tt)
            for (q,ids), (a,b,h,norm,token,nmax) in zip(batch,vals):
                tid=int(token)
                rec={k:v for k,v in q.items() if k!='text'}
                rec.update(batch=j,length=len(ids),input_sha256=hashlib.sha256(bytes(json.dumps(ids),'ascii')).hexdigest(),
                           logit_A=a,logit_B=b,top_logit=h,top_id=tid,top_token=tk.decode([tid]),nmax=int(nmax),logsumexp=norm,
                           action='A' if tid==A else ('B' if tid==B else '?'))
                assert int(nmax)>=1 and h>=max(a,b)
                raw.append(rec);f.write(toline(rec))
            f.flush();done+=len(batch)
            if j==0 or (j+1)%12==0 or j+1==len(chunks):
                print(key,done,'/',len(cases),'elapsed',round(time.perf_counter()-begin,2),'s, peak GiB',round(mx.get_peak_memory()/2**30,2),file=sys.stderr,flush=True)
    mx.synchronize()
    output=results(raw,key)
    meta.update(end=now(),raw_sha256=sha(target),runner_sha256=sha(HERE/'run.py'),batch_seconds=times,n=len(raw),
                peak_mlx_bytes=mx.get_peak_memory(),seconds_in_script=time.perf_counter()-begin)
    out.write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n')
    return output
if __name__=='__main__':
    if len(sys.argv)==1:
        spec=json.load(sys.stdin);dest=HERE/'observations'
    else:
        if len(sys.argv)!=3 or sys.argv[1] not in MODELS:raise SystemExit('usage: python run.py MODEL_ID FRESH_DIRECTORY')
        spec=next(r for r in json.loads((HERE/'plan.json').read_text())['runs'] if r['id']==sys.argv[1])
        dest=Path(sys.argv[2])
    print(json.dumps(measure(spec,dest),allow_nan=False))
