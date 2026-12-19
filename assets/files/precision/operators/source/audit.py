"""Offline checks and aggregates. Only Python's standard library is required."""
import csv,hashlib,json,math,statistics as st,struct
from pathlib import Path
from fetch import BASE,DATA,REVS

def rows(n):
    with (DATA/n).open() as f:return list(csv.DictReader(f))
def read(n):return json.loads((DATA/n).read_text())
def total(rr,c):return sum(int(v[c]) for v in rr)
def values(rr,c):return [float(v[c]) for v in rr]
def bf(v):
    u=struct.unpack('>I',struct.pack('>f',float(v)))[0]
    i=(u+32767+((u>>16)&1))>>16
    return struct.unpack('>f',struct.pack('>I',i<<16))[0]
def checksum():
    if (BASE/'manifest.json').exists():
        for k,v in read_manifest().items():
            assert hashlib.sha256((BASE/k).read_bytes()).hexdigest()==v,k
def read_manifest():return json.loads((BASE/'manifest.json').read_text())
def audit():
    checksum()
    ref=None
    summary=[]
    operators=rows('operators.csv')
    rotations=rows('rope.csv')
    assert len(operators)==5 and len(rotations)==50
    for i,ckpt in enumerate(REVS):
        r=rows('positions-'+ckpt+'.csv')
        assert len(r)==2048 and len({(v['block'],v['position']) for v in r})==2048
        ids=[int(v['token_id']) for v in r]
        if ref is None:ref=ids
        assert ids==ref
        info=read('block-'+ckpt+'.json')
        flat=operators[i]
        assert flat['checkpoint']==ckpt
        for group,v in info['stats'].items():
            for k,n in v.items():assert float(flat[group+'_'+k])==n
        assert float(flat['native_hf_max_error'])==0
        for v in r:
            a,b=float(v['score8']),float(v['score9'])
            assert a>b and bf(a)==float(v['bf8']) and bf(b)==float(v['bf9'])
            assert (bf(a)==bf(b))==bool(int(v['gate_tie_new']))
            assert not int(v['gate_swap']) or bf(a)==bf(b)
            assert not int(v['rms_swap']) or not int(v['rms_gap_guard'])
            if ckpt=='Release':
                assert (set(v['original_route'].split())!=set(v['cast_route'].split()))==bool(int(v['gate_swap']))
        for a,b in [('rms_swap','rms_swap'),('rms_diff_coordinates','rms_components'),('rms_gap_guard','rms_safe'),
                    ('gate_tie_new','router_ties'),('gate_swap','router_swaps'),('gate_low','router_low'),
                    ('gate_high','router_high'),('gate_guard','router_guard')]:
            assert total(r,a)==int(flat[b])
        for name,kind in [('rms_early_rel','rms_early_rel'),('rms_late_rel','rms_late_rel'),
                          ('rms_early_angle','rms_early_turn'),('rms_late_angle','rms_late_turn')]:
            assert math.isclose(st.median(values(r,name)),float(flat[kind]),rel_tol=1e-12)
        for mode in ('fp32','full_bf'):
            t=next(v for v in rotations if v['checkpoint']==ckpt and v['mode']==mode and v['offset']=='2048')
            assert total(r,mode+'_rope_routes')==int(t['routes'])
            assert total(r,mode+'_rope_top')==int(t['top_switch'])
        summary.append([ckpt,total(r,'rms_swap'),total(r,'full_bf_rope_routes'),total(r,'gate_tie_new'),total(r,'gate_swap')])
        print('Checkpoint',*summary[-1])
    test=rows('holdout.csv')
    a=read('holdout.json')
    assert len(test)==len({v['source_index'] for v in test})==30720
    for v in test:
        l,u=float(v['score8']),float(v['score9'])
        assert l>u and (bf(l)==bf(u))==bool(int(v['cast_tie']))
        assert not int(v['swap']) or int(v['cast_tie'])
    for k in ['rms','swap','cast_tie','base_tie','rope32','rope_bf','rms_tie','rope_bf_tie','rope32_tie']:
        assert total(test,k)==a[k]
    for k in ['expert_relative','mask_relative','block_relative']:
        for t in (0,1):
            x=values([r for r in test if int(r['swap'])==t],k)
            assert st.median(x)==a[k+str(t)]
    fb=rows('fallback.csv')
    assert {v['source_index'] for v in fb}=={v['source_index'] for v in test if v['cast_tie']=='1'}
    assert total(fb,'cpu')==a['swap'] and total(fb,'retained')==0
    assert all(int(v['low_id'])+int(v['high_id'])>=1 for v in fb)
    cases=read('fp32-cases.json')
    for mode in ('float_inputs','bf_inputs'):
        stats=[r for r in rows('fp32-shifts.csv') if r['variant']==mode]
        cases2=[r for r in cases if r['variant']==mode]
        assert total(stats,'n')==len(test) and total(stats,'changed')==len(cases2)
        for c in cases2:
            d=c['values']
            assert d['fp32_0']['expert8']!=d['fp32_2048']['expert8']
            assert d['fp64_0']['expert8']==d['fp64_2048']['expert8']
    train=rows('adam-training.csv')
    arms=['fp32','master','writeback','gain_only','matrix_only']
    assert len(train)==700 and len({(v['seed'],v['arm'],v['lr'],v['step']) for v in train})==700
    assert {v['n'] for v in train}=={'240288'}
    stats={}
    assert list(read('cell.json').values())==['unsat','unsat']
    summary=rows('precheck-summary.csv')
    cert=rows('precheck.csv')
    assert len(cert)==40960 and len(summary)==6
    for group in summary:
        name=group['panel']
        x=[v for v in cert if v['panel']==name]
        comp=test if name=='Second' else rows('positions-'+name+'.csv')
        measure='rms' if name=='Second' else 'rms_swap'
        assert len(x)==int(group['n'])==len(comp)
        assert int(group['certified'])==total(x,'certified')
        assert int(group['unsupported'])==len(x)-total(x,'supported')
        assert total(x,'switched')==int(group['switches'])==total(comp,measure)
        assert int(group['abstained'])==len(x)-total(x,'certified')
        assert int(group['uncertified_but_unchanged'])==int(group['abstained'])-total(x,'switched')
        for a,b in zip(x,comp):
            assert a['switched']==b[measure] and a['block']==b['block'] and a['position']==b['position']
            assert int(a['certified'])==int(a['supported']=='1' and float(a['slack'])>0)
            assert a['certified']=='0' or a['switched']=='0'
    checks=rows('gain-trace.csv')
    assert len(checks)==12000
    assert len({(v['seed'],v['lr'],v['step']) for v in checks})==len(checks)
    for v in checks:
        assert 511/512<float(v['min_gamma'])<=float(v['max_gamma'])<257/256
        assert int(v['n'])==480 and v['changed_after_cast']=='0'
    for lr in ['0.0003','3e-05']:
        for s in range(5):
            pair=[v for v in train if int(v['seed'])==s and v['lr']==lr and v['step']=='1' and v['arm']!='fp32']
            assert len(pair)==4
            for k in ('train_nll','probe_nll','norm_proposal','norm_applied','delta_deg'):
                assert len({v[k] for v in pair})==1
        x={}
        for arm in arms:
            arm_rows=[v for v in train if v['lr']==lr and v['arm']==arm]
            final=sorted([v for v in arm_rows if v['step']=='1200'],key=lambda v:int(v['seed']))
            assert len(final)==5
            ys=values(final,'test_nll')
            x[arm]=dict(mean=st.mean(ys),sd=st.stdev(ys),ys=ys,mean_gains=st.mean(values(final,'rms_gain_moved')),
                        silent=st.mean(int(r['unchanged'])/int(r['nonzero']) for r in final),
                        angle=st.mean(values(final,'delta_deg')))
        diff=[b-a for b,a in zip(x['writeback']['ys'],x['master']['ys'])]
        trace=[v for v in checks if v['lr']==lr]
        obs=dict(low=min(values(trace,'min_gamma')),high=max(values(trace,'max_gamma')),
                 events=total(trace,'n'),writes=total(trace,'nonzero_proposal'),moved=total(trace,'changed_after_cast'))
        stats[lr]=dict(arms=x,diff=diff,mean_diff=st.mean(diff),sd_diff=st.stdev(diff),observed=obs)
        print('Training',lr,'paired loss difference',st.mean(diff),'range',(min(diff),max(diff)))
    assert len(rows('adam-bound.csv'))==1200
    assert read('checks.json')['queries']==dict(rms_two_outputs='sat',rope_stored_table='sat',router_example='sat',
        strict_inversion_after_rne='unsat',unit_cell_escape='unsat',normal_bf16_decay_change='unsat')
    proof=(DATA/'lean-check.txt').read_text()
    assert proof.count('depends on axioms')==10 and 'sorryAx' not in proof and 'error' not in proof
    return stats
if __name__=='__main__':
    result=audit()
    dest=DATA/'adam-stats.json'
    if dest.is_file() and (BASE/'manifest.json').exists():
        expected=read('adam-stats.json')
        for r,x in result.items():
            for arm,d in x['arms'].items():
                assert math.isclose(expected[r]['arms'][arm]['mean'],d['mean'],abs_tol=1e-12)
    else:
        dest.write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')
    print('Verified the recorded positions, training curves, gain trace, Z3 and Lean logs.')
