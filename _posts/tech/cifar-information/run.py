"""Paired from-scratch learning from frozen RGB training files, on CPU."""
from pathlib import Path
import os,sys,json,time,platform,multiprocessing,argparse
from functools import lru_cache
from concurrent.futures import ProcessPoolExecutor,as_completed
import learner as c,students,native,protocol
from learner import np,t
from protocol import H,SMALL,ALL,digest
from rank import CACHE
RAW=Path(os.environ.get("PACK_RAW",H/'raw'))
FILES=Path(os.environ.get("PACK_FILES",H/'packets'))
PLAN=json.loads((H/'plan.json').read_text())
RUN=PLAN['runs'][0]
P=RUN['params']
MAN=json.loads((FILES/'manifest.json').read_text())
META=dict(full=MAN['reference'],**MAN['files'])
WORKERS=int(os.environ.get('CIFAR_WORKERS','4'))
def read_arr(key,name):
    return np.load(CACHE/'train'/key/(name+'.npy'),mmap_mode='c',allow_pickle=False)
@lru_cache(maxsize=4)
def inputs(arch,key):
    x=read_arr(key,'native' if arch=='native' else 'small')
    y=read_arr(key,'label')
    return t.from_numpy(x),t.from_numpy(y)
def test(arch):
    return native.read('test') if arch=='native' else c.read('test')
def validate():
    assert PLAN==protocol.design()
    assert P['protocol']==digest(H.parent/'protocol.md')
    assert 1<=WORKERS<=4 and t.get_num_threads()==1
    assert len(P['packet_sha'])==13 and len(P['keys'])==14
    assert len(jobs())==1680
    assert c.check_data()
    for key in P['keys']:
        spec=META[key]
        if key!='full':
            f=FILES/(key+'.c10')
            assert f.stat().st_size==spec['bytes'] and digest(f)==spec['sha']==P['packet_sha'][key]
        for name,tag in [('native','rgb'),('small','small'),('label','labels')]:
            ary=read_arr(key,name)
            assert ary.shape[0]==spec['n'] and c.sha(ary.tobytes())==spec[tag],(key,name)
            if name=='label':assert np.array_equal(ary,np.arange(len(ary))%10)
    return True
def jobs():
    return [(a,k,s)for archs in [SMALL,['native']]for k in P['keys']for a in archs for s in P['seeds'][a]]
def fpath(item):
    a,k,s=item
    return RAW/a/k/(str(s)+'.u8')
def fit(item,smoke=False):
    a,k,seed=item
    start=time.monotonic()
    data=inputs(a,k)
    steps=4 if smoke else P['steps']
    trace=[4]if smoke else P['trace']
    if smoke:ev=tuple(z[:100]for z in data)
    else:ev=test(a)
    if a=='native':
        info,pred,_=native.fit(data,ev,seed,steps=steps,trace=trace)
    else:
        info,pred,_=students.student(a,data,ev,seed,steps=steps,checkpoints=trace)
    buf=b''.join(pred[str(z)].tobytes()for z in trace)
    assert len(buf)==len(trace)*len(ev[1]) and max(buf)<10
    assert info['correct']==int((pred[str(steps)]==ev[1].numpy()).sum())
    if not smoke:
        path=fpath(item);path.parent.mkdir(exist_ok=True,parents=True)
        with path.open('xb')as f:f.write(buf)
    return dict(key=k,seconds=time.monotonic()-start,sha=c.sha(buf),**info)
def summarize(rows):
    d={(r['architecture'],r['key'],r['seed']):r for r in rows}
    assert len(d)==len(rows)==len(jobs()) and set(d)==set(jobs())
    for a,key,seed in jobs():
        r=d[a,key,seed];ref=d[a,'full',seed]
        for field in ['initial','draw_state','transform_state','params','state_bytes']:
            assert r[field]==ref[field],(field,a,key,seed)
        assert c.sha(fpath((a,key,seed)).read_bytes())==r['sha']
    def score(a,k,z=1000):
        seeds=P['seeds'][a]
        return sum(d[a,k,s]['trajectory'][str(z)]for s in seeds)/(len(seeds)*100)
    def worst(models,k):
        return max(round(score(a,'full')-score(a,k),7)for a in models)
    def losses(models):
        return {spec:[[META[k]['bytes']/1000,worst(models,k)] for k in keys]for spec,keys in P['groups'].items()}
    return {
        '1':{a:[[META[k]['n']/1000,score(a,k)] for k in P['groups']['medium']]for a in SMALL},
        '2':losses(SMALL),
        '3':{k:[[j,score('native',k,j)]for j in P['trace']] for k in P['native_curves']},
        '4':losses(ALL)}
def train():
    started=time.monotonic();start=c.now()
    validate()
    RAW.mkdir(exist_ok=True)
    ledger=RAW/'observations.jsonl'
    if ledger.exists():raise FileExistsError('Specify a fresh PACK_RAW directory')
    env=dict(start=start,num_threads=t.get_num_threads(),workers=WORKERS,python=platform.python_version(),machine=platform.machine(),system=platform.system(),release=platform.release(),torch=t.__version__,numpy=np.__version__,plan_sha=digest(H/'plan.json'),run_sha=digest(H/'run.py'))
    c.write_json(RAW/'environment.json',env)
    gathered=[]
    with ledger.open('x')as line:
        for group in [SMALL,['native']]:
            with ProcessPoolExecutor(max_workers=WORKERS,mp_context=multiprocessing.get_context('spawn'))as pool:
                tasks=[job for job in jobs() if job[0] in group]
                futs=[pool.submit(fit,i)for i in tasks]
                for f in as_completed(futs):
                    r=f.result()
                    gathered.append(r)
                    print(json.dumps(r,allow_nan=False),file=line,flush=True)
                    if len(gathered)%20==0:
                        print(c.now(),len(gathered),'/ 1680',r['architecture'],r['key'],round(time.monotonic()-started,2),'sec',file=sys.stderr,flush=True)
    points=summarize(gathered)
    c.write_json(RAW/'capture.json',dict(id='paired',start=start,seconds=time.monotonic()-started,gpus=0,device='CPU',points=points))
    return dict(points=points)
if __name__=='__main__':
    if not __debug__:raise RuntimeError('Enable Python assertions')
    ap=argparse.ArgumentParser()
    ap.add_argument('--smoke',action='store_true')
    ap.add_argument('--all',action='store_true')
    args=ap.parse_args()
    if args.smoke:
        validate()
        for a in ALL:
            rows=[fit((a,k,21999),True)for k in ['full','s0500','h50000']]
            assert len({r['initial']for r in rows})==len({r['transform_state']for r in rows})==1
            print(a,'paired training-only check passed',rows[0]['params'])
    else:
        if not args.all:assert json.load(sys.stdin)==RUN
        print(json.dumps(train(),allow_nan=False))
