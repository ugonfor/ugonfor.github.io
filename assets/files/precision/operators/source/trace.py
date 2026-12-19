"""Rerun just the writeback arm and record every gain update before/after rounding."""
import csv,json
from train import DATA,corpus,run,SEEDS,RATES,STEPS
if __name__=='__main__':
    tr,dev,test=corpus()
    records=[]
    for s in SEEDS:
        records_seed=[]
        for r in RATES:
            rows=run(s,r,'writeback',tr,dev,test,trace=records_seed)
            print(s,r,rows[-1]['test_nll'],flush=True)
            check=json.loads((DATA/'runs'/f'run-{s}.json').read_text())
            assert rows==[v for v in check if v['lr']==r and v['arm']=='writeback']
        records.extend(records_seed)
    assert len(records)==STEPS*len(SEEDS)*len(RATES)
    with (DATA/'gain-trace.csv').open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=records[0].keys())
        w.writeheader()
        w.writerows(records)
