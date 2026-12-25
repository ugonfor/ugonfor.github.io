#!/usr/bin/env python3
"""Read the frozen selection rule or verify and reproduce the Token-Optimal Search study."""
import argparse,hashlib,json,os,subprocess,sys,tempfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
DESCR={
 'U':'Uniform over legal draws','R':'No-model rule','H':'Two proposals, then rule',
 'G':'Ask again only on improvement','L1':'Detailed, 4 at once','L2':'Detailed, 2 + 2',
 'L4':'Detailed, 1 + 1 + 1 + 1','M4':'Detailed, hide new scores',
 'S1':'Short, 4 at once','S2':'Short, 2 + 2','S4':'Short, 1 + 1 + 1 + 1',
 'B6':'Fixed past-winner program','Warm':'Best initial program'
}
def advice(report,cap,model):
    table=report['calibration']['schedule']
    budget=max((int(b) for b in table if int(b)<=cap),default=None)
    if budget is None:raise ValueError('Budget must be non-negative')
    group='model' if model else 'all'
    schedule=table[str(budget)][group]
    print(f'Lookup for {cap:,} tokens. Using the tested ceiling {budget:,}, 4 new proposals, 768 development fits.')
    if not schedule:
        print('No scheduled model arm at this ceiling.')
        return
    print('Policy names were frozen on 40 development groups. Validation below uses the remaining 40 groups and 192 books.')
    print('Lower test bpc is better. Differences subtract the no-model rule R. Intervals condition on calibration.')
    for label in ['lowest','frugal']:
        result=report['schedule_test']['results'][str(budget)][group][label]
        name=schedule[label]
        if name!=result['policy']:raise RuntimeError('Schedule and held-out results disagree')
        print(f'{label:>7}  {name}: {DESCR[name]}')
        print(f'         Mean {result["tokens"]:.1f} tokens. {result["bpc"]:.5f} bpc, delta {result["difference"]:+.5f} [{result["ci"][0]:+.5f}, {result["ci"][1]:+.5f}]')
    print('The frugal rule spends the least among policies within one paired standard error of the calibration leader.')
    print('These are results for one model and one finite program library. Calibration is excluded from the per-use budget.')
def manifest():
    f=HERE/'SHA256SUMS'
    if not f.is_file():return
    lines=f.read_text().splitlines()
    for row in lines:
        expected,k=row.split('  ',1)
        p=(HERE/k).resolve()
        if not p.is_relative_to(HERE) or hashlib.sha256(p.read_bytes()).hexdigest()!=expected:raise RuntimeError(k)
    print('Verified',len(lines),'file checksums',flush=True)
def invoke(*args):
    subprocess.run([sys.executable,*map(str,args)],check=True,cwd=HERE)
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--budget',type=int,help='Total input + output token cap. Use nearest lower tested cap.')
    parser.add_argument('--model-only',action='store_true',help='Require at least one model call')
    parser.add_argument('--results',type=Path,help='Download results.json alongside run.py to use this option')
    parser.add_argument('--verify',action='store_true',help='Check hashes, measurement tables, token counts and every program selection in the bundle')
    parser.add_argument('--analyze',action='store_true',help='Replay all choices, resampling and policy calibration. Requires the full bundle and NumPy.')
    parser.add_argument('--train',type=Path,help='Retrain in a new folder using the stored model responses and public PG-19 text')
    parser.add_argument('--cache',type=Path,help='Optional cache directory containing pg19/<book-id>.txt')
    args=parser.parse_args()
    if not __debug__:parser.error('Use regular Python without -O so checks are active.')
    if args.budget is not None and args.budget<0:parser.error('Use a non-negative token cap.')
    if args.cache and not args.train:parser.error('--cache belongs with --train.')
    if args.verify or args.analyze or args.train:
        if not (HERE/'checks/verify.py').exists():parser.error('Extract the reproduction archive to use --verify, --analyze or --train.')
        manifest()
        invoke('checks/verify.py')
        for check in ('checks/archived.py','checks/equal_books.py'):
            invoke(check,*(['--intervals'] if args.analyze else []))
    if args.analyze:
        invoke('study/choose.py','--replay')
        with tempfile.TemporaryDirectory() as temp:
            dest=Path(temp)
            invoke('analysis/summarize.py',dest)
            # Supply the private output directory directly to the locked scoring function.
            sys.path.insert(0,str(HERE/'analysis'))
            from select_schedule import score
            score(dest)
            invoke('followup/compare.py',dest)
            for filename in ['archive-books.csv','archive-test.json','books.csv','episodes.csv','policies.csv','contrasts.csv','calls.csv','summary.json','schedule-test.json']:
                if (dest/filename).read_bytes()!=(HERE/'artifacts'/filename).read_bytes():raise AssertionError(filename)
            print('PASS 9 matching analysis tables.',flush=True)
            invoke('followup/evidence.py',dest)
            if (dest/'evidence.json').read_bytes()!=(HERE/'artifacts/evidence.json').read_bytes():raise AssertionError('evidence.json')
            print('PASS post hoc equal-book table.',flush=True)
        invoke('checks/intervals.py')
    if args.train:
        invoke('checks/replicate.py',args.train.resolve(),*([args.cache.resolve()] if args.cache else []))
    source=args.results or (HERE/'results.json' if (HERE/'results.json').exists() else HERE/'notes/token-search/results.json')
    if not source.exists():parser.error('Use --results with the downloaded data file.')
    report=json.loads(source.read_text())
    if report['code_sha256']!=hashlib.sha256(Path(__file__).read_bytes()).hexdigest():raise RuntimeError('The script and results have different versions.')
    primary=report['contrasts']['L1-S2']
    print(f'Primary test, detailed once minus short twice: {primary["diff"]:+.5f} bpc, 95% CI [{primary["ci"][0]:+.5f}, {primary["ci"][1]:+.5f}]')
    advice(report,args.budget if args.budget is not None else 512,args.model_only)
if __name__=='__main__':main()
