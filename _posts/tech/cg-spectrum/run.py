"""Full entry point. Unzip the reproduction archive first.
python run.py --verify                       # audit archived observations
python run.py --replay fresh                 # remeasure both frozen experiments
python run.py --smoke                        # development seeds only
The calculations use synthetic arrays only. No network or credentials are needed.
Python, a compiler and the public dependencies in primary/requirements.txt are required.
"""
from pathlib import Path
import json
import sys
from datetime import datetime,timezone
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'primary'))
from primary import run as core
from primary import policy
import numpy as np

SEED=270103
NAMES={'train':1,'validation':2,'holdout':3,'speed':4,'smoke':5}
GROUPS={'path':0,'wide':1,'ring':2,'patch':3}
RATIOS=np.arange(9)/8
SIZES=(6,24,48,96)
RULE=['norm',.875,'none',0]
timer=core.START

def inputs(n,m,phase,level=None,kind='path'):
    g=np.random.default_rng([SEED,NAMES[phase],GROUPS[kind],n])
    center,spread=(1.8,1.05) if kind=='wide' else (.75,.42)
    v=g.uniform(-center,center,(m,n//2))
    z=g.uniform(-spread,spread,(m,n//2))
    v=np.stack([v-z,v+z],axis=-1).reshape(m,n)
    u=g.random((m,n))
    a=g.random((m,1)) if level is None else np.full((m,1),level)
    if kind=='patch':
        a=np.where(g.random((m,1))<.5,np.arange(n)<n//2,np.arange(n)>=n//2).astype(float)
    inter=np.arange(n)%2
    t=(1-a)*np.where(inter,.45+.70*u,.65+.80*u)+a*np.where(inter,1.10+.75*u,.22+.50*u)
    if kind!='ring': t[:,-1]=0.
    return v,t

def raw(v,t,shift):
    if shift:
        v=np.roll(v,-1,1)
        t=np.roll(t,-1,1)
    y=core.extend(core.directed(v,t),RULE)
    return np.roll(y,1,axis=1) if shift else y

def measures(v,t):
    def score(shift):
        q=core.orth(raw(v,t,shift))
        return (q*core.apply(v,t,q)).sum((1,2))/(v.shape[1]//2)
    return np.stack([score(0),score(1)],1)

def scores(v,t,config):
    op,a,b=config
    half=abs(v-np.roll(v,-1,axis=1))*.5
    s=np.hypot(t,a*half) if op==1 else t+a*half if op==2 else t
    diff=(s[:,1::2]-s[:,::2]).sum(1)
    return diff-b*(t.sum(1)/np.sum(t>0,axis=1))*(t[:,-1]==0)

def select(v,t,config): return scores(v,t,config)>0.
def menu():
    for op in (1,2):
        for a in (0.,.25,.5,.75,1.,1.25,1.5,2.,2.5,3.):
            for x in range(-4,5): yield (op,a,x/4)

def training(count,valid,smoke=False):
    tic=timer()
    table={}
    for phase,size in [('train',count),('validation',valid)]:
        out=[]
        for n in core.TRAIN:
            v,t=inputs(n,size,phase if not smoke else 'smoke')
            e=measures(v,t)
            out.append((v,t,e))
        table[phase]=out
    gen=timer()-tic
    bank=list(menu())
    def obj(program,split):
        return float(np.mean([np.where(select(v,t,program),e[:,1],e[:,0]).mean() for v,t,e in table[split]]))
    train=[obj(p,'train') for p in bank]
    picks=[min([i for i,(op,a,b) in enumerate(bank) if op==kind and a==x],key=lambda i:train[i])
           for kind in (1,2) for x in sorted(set(p[1] for p in bank))]
    val=[obj(bank[i],'validation') for i in picks]
    idx=picks[int(np.argmin(val))]
    return dict(choice=bank[idx],index=idx,train=train,shortlist=picks,validation=val,
                train_inputs=[core.digest(v,t) for v,t,e in table['train']],
                validation_inputs=[core.digest(v,t) for v,t,e in table['validation']],
                inputs_and_objectives_seconds=gen,total_fit_seconds=timer()-tic)

def compiled():
    import pyximport
    pyximport.install(build_dir=str(core.OUT/'_group_build'),language_level=3)
    from group_fast import solve
    return solve

def comparison(v,t,gate,cell,data,solver=None):
    n=v.shape[1]
    k=n//2
    ref,target=np.linalg.eigh(core.matrix(v,t))
    ref=ref[:,:k]
    target=target[:,:,:k]
    results=[]
    spectra=[]
    for shift in (0,1):
        q=core.orth(raw(v,t,shift))
        e=np.linalg.eigvalsh(core.reduced(v,t,q))
        assert (e-ref).min()>-1e-8
        spectra.append(e)
        results.append(core.metrics(e,ref,q,target))
    alpha={'fixed':np.zeros(len(v),bool),'shift':np.ones(len(v),bool),
           'bonds':select(v,t,(3,0.,0.)),'energy':select(v,t,(1,1.,0.)),
           'gate':select(v,t,gate),'oracle':results[1]['band']<results[0]['band']}
    stats={}
    check=0.
    for name,choice in alpha.items():
        rec={field:np.where(choice,results[1][field],results[0][field]) for field in results[0]}
        stats[name]=rec
        if solver and name in ('fixed','energy','gate','bonds'):
            param={'fixed':(0,), 'energy':(1,1.,0.),'gate':gate,'bonds':(3,)}[name]
            other=np.stack([solver(a,b,*param) for a,b in zip(v,t)])
            check=max(check,float(abs(other-np.where(choice[:,None],spectra[1],spectra[0])).max()))
    assert check<1.e-8
    data[cell+'_loss']=np.stack([np.stack([s['band'],s['ground'],s['gap'],s['overlap']],1)
                                 for s in results],1)
    data[cell+'_decisions']=np.stack(list(alpha.values()),axis=1)
    return dict(n=n,count=len(v),inputs=core.digest(v,t),order=list(alpha),
                means={name:{f:float(a.mean()) for f,a in rec.items()} for name,rec in stats.items()},
                shifts={name:int(choice.sum()) for name,choice in alpha.items()},
                comparisons={key:core.paired(stats['gate']['band'],stats[key]['band'],4306+n)
                             for key in ('fixed','energy','bonds','oracle')},
                max_band_check=check if solver else None)

def speed(solve,gate,n,blocks,smoke=False):
    exact=core.native()
    v,t=inputs(n,32,'speed' if not smoke else 'smoke')
    pairs=list(zip(v,t))
    funcs=dict(exact=lambda x,y:exact(x,y,0),fixed=lambda x,y:solve(x,y,0),
               bonds=lambda x,y:solve(x,y,3),energy=lambda x,y:solve(x,y,1,1.,0.),
               gate=lambda x,y:solve(x,y,*gate))
    times=core.latency(funcs,pairs,max(1,192//n),np.random.default_rng([SEED,n,60]),blocks)
    ref=np.stack([exact(x,y,0) for x,y in pairs])
    for name,fn in funcs.items():
        val=np.stack([fn(x,y) for x,y in pairs])
        times[name]['band']=float(abs(val-ref).mean())
    return times

def check():
    core.lock_check()
    frozen=json.loads((ROOT/'followup-freeze.json').read_text())
    for name,h in frozen['sha256'].items():
        if core.sha(ROOT/name)!=h: raise ValueError('Changed file: '+name)
    assert json.loads((ROOT/'primary'/'model.json').read_text())['program']==RULE
    return frozen

def experiment(spec,out):
    frozen=check()
    core.OUT=out
    expected=json.loads((ROOT/'plan.json').read_text())['runs'][-1]
    assert (expected['params'],expected['id'],expected['figures'])==(spec['params'],spec['id'],spec['figures'])
    start=datetime.now(timezone.utc).isoformat()
    tic=timer()
    p=spec['params']
    solver=compiled()
    info=training(p['train'],p['validation'])
    core.dump('group-fit.json',info)
    choice=info['choice']
    print('grouping function',choice,file=sys.stderr)
    data={}
    cells={}
    for n in SIZES:
        for i,level in enumerate(RATIOS):
            key=f'path{n}_{i}'
            v,t=inputs(n,p['count'],'holdout',level)
            cells[key]=comparison(v,t,choice,key,data,solver)
        print(n,'grouping sweep complete',file=sys.stderr)
    for kind in ('wide','ring','patch'):
        key=f'{kind}24'
        cells[key]=comparison(*inputs(24,p['count'],'holdout',0,kind),choice,key,data,
                              solver if kind!='ring' else None)
    times={n:speed(solver,choice,n,p['blocks']) for n in [6,24,96,384]}
    np.savez_compressed(out/'groups.npz',**data)
    core.dump('groups.json',dict(cells=cells,times=times,ratios=RATIOS))
    core.dump('log-group.json',dict(start=start,frozen=frozen['frozen_utc'],
                                    protocol=core.sha(ROOT/'followup-freeze.json'),
                                    seed=SEED,internal_elapsed_seconds=timer()-tic,
                                    python=core.platform.python_version(),numpy=np.__version__,
                                    scipy=core.scipy.__version__,params=p))
    def curves(keys,regret=False):
        def value(i,name):
            m=cells['path24_'+str(i)]['means']
            return m[name]['band']-(m['oracle']['band'] if regret else 0)
        return {name:[[float(x),value(i,name)] for i,x in enumerate(RATIOS)] for name in keys}
    return {'points':{'12':curves(['fixed','gate','energy']),'13':curves(['energy','gate','bonds'],True)}}

def smoke():
    core.OUT=ROOT
    core.smoke()
    solver=compiled()
    fit=training(16,8,True)
    for n in [6,24,48,96]:
        for x in (0.,.5,1.):
            comparison(*inputs(n,8,'smoke',x),fit['choice'],'dev',{},solver)
    speed(solver,fit['choice'],12,2,True)
    print('PASS grouping, singleton ends and costs')

def replay(target):
    check()
    target=Path(target).resolve()
    target.mkdir(parents=True,exist_ok=False)
    core.replay(target/'primary')
    assert core.read('model.json')['program']==RULE
    spec=json.loads((ROOT/'plan.json').read_text())['runs'][-1]
    point=experiment(spec,target)
    core.dump('points-group.json',point)
    import audit
    audit.main(target)

if __name__=='__main__':
    if sys.argv[1:]==['--verify']:
        import audit
        audit.main()
    elif sys.argv[1:]==['--smoke']: smoke()
    elif sys.argv[1:2]==['--replay']: replay(sys.argv[2] if len(sys.argv)>2 else 'replay')
    elif len(sys.argv)==1: print(json.dumps(experiment(json.load(sys.stdin),ROOT),allow_nan=False))
    else: raise SystemExit('python run.py [--verify | --smoke | --replay [fresh-directory]]')
