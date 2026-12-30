"""Local single-device pilot. Run from this directory after verifying the inputs.
Runs one or more fixed checkpoints in order. The article ingests finished measurements.
"""
from pathlib import Path
import os,sys,time,traceback,argparse,resource
from arena import MODELS, cases, messages, decision, input_case, canon, dumps, rows, fingerprint
from decoder import Codec, config, digest, stamp, net, smoke, verify_files, forward, load
LOCKED=['run.py','decoder.py','arena.py','mazes.py','locked/protocol.md','locked/pg19.json','locked/weights.json','locked/cases.jsonl','locked/games.json','fetch_weights.py']
def manifest():
    return {p:digest(p) for p in LOCKED}
def append(p,x):
    with open(p,'a') as h:
        h.write(canon(x)+'\n')
        h.flush()
        os.fsync(h.fileno())
def seal():
    if Path('locked/program.json').exists():raise ValueError('Already sealed')
    assert rows('locked/cases.jsonl')==[input_case(r) for r in cases()]
    dumps('locked/program.json',{'time':stamp(),'sha256':manifest(),'config':config()})
def collect(m,store,dest):
    import mlx.core as mx
    import numpy as np
    started=stamp(); t0=time.monotonic()
    part=store/m
    part.mkdir(exist_ok=True,parents=True)
    path=dest/(m+'.jsonl'); log=dest/'timing.jsonl'
    meta=load('locked/program.json')
    meta_hash=digest('locked/program.json')
    assert meta['sha256']==manifest()
    seq=cases()
    recorded=rows(path) if path.is_file() else []
    if len(recorded)==len(seq):raise ValueError('Already recorded, refusing to replace '+m)
    first=len(recorded); last=first
    timing=dict(model=m,start=started,first=first,lock=meta_hash,config=config(),device=mx.device_info()['device_name'])
    try:
        for j,item in enumerate(recorded):
            case=seq[j]
            assert item['case']==case['id'] and item['model']==m and item['lock']==meta_hash
            if case['live']:assert item['state']==digest(part/(item['case']+'.npy'))
        verify_files(m)
        c=Codec()
        q=net(m)
        timing['smoke']=smoke(q,c)
        print(stamp(),m,'verified',timing['smoke'],flush=True)
        loop=time.monotonic()
        for idx in range(first,len(seq)):
            r=seq[idx]
            ids=c.ids(messages(r))
            out,states=forward(q,ids,r['live'])
            assert (states is not None)==bool(r['live'])
            decision_idx=int(out['scores'][1]>out['scores'][0])
            record=dict(case=r['id'],model=m,lock=meta_hash,input_hash=fingerprint(ids),n_tokens=len(ids),
                        top_text=c.decode([out['full_top']]),**out,**decision(r,decision_idx))
            if r['live']:
                assert states.shape==(36,2560)
                if r['branch']=='action':
                    record['flag_edit']=int((out['mid'][1]>out['mid'][0])==bool(r['flip']))
                file=part/(r['id']+'.npy')
                if not file.exists():
                    tmp=file.with_suffix('.tmp')
                    with tmp.open('wb') as f:np.save(f,states,allow_pickle=False)
                    tmp.replace(file)
                else: assert np.array_equal(np.load(file,allow_pickle=False),states),'Uncommitted state changed'
                record['state']=digest(file)
            append(path,record)
            last=idx+1
            if last in [1,4,48,96] or last%64==0 or last==len(seq):
                print(stamp(),m,f'{last}/{len(seq)}',round(time.monotonic()-loop,1),'s',flush=True)
        timing['complete']=True
    except BaseException as error:
        timing['complete']=False
        timing['error_type']=type(error).__name__
        raise
    finally:
        timing.update(stop=last,end=stamp(),seconds=time.monotonic()-t0,peak_bytes=mx.get_peak_memory())
        append(log,timing)
    print(stamp(),'committed',m,last,round(timing['seconds'],2),'s',flush=True)
if __name__=='__main__':
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument('--seal',action='store_true')
    a.add_argument('--model',choices=MODELS)
    a.add_argument('--states',type=Path,default=Path('../work/residuals'))
    a.add_argument('--dest',type=Path,default=Path('raw'))
    args=a.parse_args()
    if args.seal:seal()
    elif args.model:
        args.dest.mkdir(exist_ok=True,parents=True)
        collect(args.model,args.states,args.dest)
    else:a.error('Specify --model or --seal')
