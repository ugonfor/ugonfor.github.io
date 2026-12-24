#!/usr/bin/env python3
"""Read the study's results, check its raw records or replay it on a clean copy."""
import argparse
import csv
import hashlib
import gzip
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
R=Path(__file__).resolve().parent
ANALYSIS=['study/analyze.py','study/order_check.py','study/transfer_analysis.py','study/feedback_analysis.py','study/filter_analysis.py','study/label_analysis.py','study/name_analysis.py']
CHECKS=['checks/opening.py','checks/sensitivity.py','checks/outcomes.py','checks/transfer_outcomes.py','checks/feedback_outcomes.py','checks/filter_outcomes.py','checks/label_outcomes.py','checks/names_outcomes.py']
def digest(file):return hashlib.sha256(file.read_bytes()).hexdigest()
def integrity():
    total=0
    for line in (R/'SHA256SUMS').read_text().splitlines():
        h,file=line.split('  ',1)
        path=R/file
        if not path.is_file() or digest(path)!=h:raise RuntimeError('Unexpected file content: '+file)
        total+=1
    print(f'Archive manifest verified for {total} files.',flush=True)
def command(dest,line):
    print('›',line,flush=True)
    env=dict(os.environ,PYTHONPATH=str(dest),PYTHONDONTWRITEBYTECODE='1')
    env.pop('PYTHONOPTIMIZE',None)
    subprocess.run([sys.executable,*line.split()],check=True,cwd=dest,env=env)
def display(file):
    data=json.loads(file.read_bytes())
    for item in data['primary']:
        print(f"{item['name']:<32}  {item['estimate']:+.6f}  [{item['lo']:+.6f}, {item['hi']:+.6f}] bpc")
    if data.get('study5'):
        v=data['study5']['primary']
        print('05 Displayed A minus 25%',*[f'{100*x:+.2f}' for x in [v['estimate'],*v['ci']]],'percentage points')
    print('Positive bpc means a lower test loss for the second method.')
    print('For independent checks, extract autoresearch-reproduction.zip and run python run.py there.')
def raw_checks(dest):
    for c in CHECKS:command(dest,c)
def equivalent(a,b):
    if type(a)==type(b) and isinstance(a,dict):return a.keys()==b.keys() and all(equivalent(a[k],b[k]) for k in a)
    if type(a)==type(b) and isinstance(a,list):return len(a)==len(b) and all(equivalent(x,y) for x,y in zip(a,b))
    if a==b:return True
    try:return math.isclose(float(a),float(b),abs_tol=1e-11,rel_tol=1e-12)
    except (ValueError,TypeError):return False
def compare_measurements(dest):
    proof=json.loads((R/'validation/replayed.json').read_bytes())
    def clean(v):
        if isinstance(v,dict):return {k:clean(x) for k,x in v.items() if k not in proof['excluded_fields']}
        if isinstance(v,list):return [clean(x) for x in v]
        return v
    count=fits=0
    for p in (R/'data').rglob('*.json.gz'):
        if 'cache' in p.relative_to(R).parts:continue
        x=json.loads(gzip.decompress(p.read_bytes()))
        y=json.loads(gzip.decompress((dest/p.relative_to(R)).read_bytes()))
        if clean(x)!=clean(y):raise RuntimeError('Different measurement: '+p.name)
        count+=1
        fits+=x['fits']
    if (count,fits)!=(proof['files'],proof['fits']):raise RuntimeError('Record count mismatch')
    print(f'All {count} measurement files matched after excluding timing fields, {fits} physical fits.')
def compare_tables(dest):
    files=sorted(p for p in (R/'artifacts').iterdir() if p.suffix in ('.json','.csv'))
    equal=0
    for p in files:
        other=dest/'artifacts'/p.name
        if digest(p)==digest(other):
            equal+=1
            continue
        def read(f):
            if f.suffix=='.json':return json.loads(f.read_bytes())
            with f.open(encoding='utf-8') as s:return list(csv.reader(s))
        if not equivalent(read(p),read(other)):raise RuntimeError('Result mismatch: '+p.name)
    print(f'Reproduced {len(files)} result tables, {equal} byte-for-byte.',flush=True)
def clone(dest,train):
    dest.mkdir(parents=True,exist_ok=True)
    if any(dest.iterdir()):raise ValueError('Pick an empty directory for the replay.')
    for sub in ['study','protocol','checks','history']:
        shutil.copytree(R/sub,dest/sub,ignore=shutil.ignore_patterns('__pycache__'))
    (dest/'artifacts').mkdir()
    if train:
        for sub in ['controller','feedback/calls','filtering/calls','labels/calls','names/calls']:
            shutil.copytree(R/'data'/sub,dest/'data'/sub)
    else:
        shutil.copytree(R/'data',dest/'data',ignore=shutil.ignore_patterns('cache'))
def replay(dest,train,cache):
    clone(dest,train)
    if train:
        if cache:shutil.copytree(cache,dest/'data/cache',ignore=shutil.ignore_patterns('*inventory*','*.part'))
        for step in ['study/run.py fetch','study/run.py pilot','checks/sanity.py','study/run.py dev',
                     'study/decide.py --replay','study/run.py search','study/run.py audit','study/books.py',
                     'study/transfer.py search','study/transfer.py audit','study/fresh.py',
                     'study/feedback.py dev --replay','study/feedback.py search','study/feedback.py audit',
                     'study/panel.py','study/filtering.py dev --replay','study/filtering.py search','study/filtering.py audit',
                     'study/labels.py dev','study/labels.py calls --replay','study/replication_books.py',
                     'study/names.py dev --replay','study/names.py search','study/names.py audit']:
            command(dest,step)
    command(dest,'checks/choices.py')
    for step in ANALYSIS:command(dest,step)
    raw_checks(dest)
    command(dest,'checks/intervals.py')
    compare_measurements(dest)
    compare_tables(dest)
def main():
    p=argparse.ArgumentParser(description=__doc__)
    g=p.add_mutually_exclusive_group()
    g.add_argument('--analyze',action='store_true',help='rebuild 6 studies from scalar records offline (NumPy)')
    g.add_argument('--train',type=Path,metavar='EMPTY_PATH',help='refit from public corpora, with recorded model decisions (NumPy)')
    g.add_argument('--results',type=Path,help='display the loss comparisons from results.json only')
    p.add_argument('--cache',type=Path,help='copy an existing data/cache folder for --train')
    args=p.parse_args()
    if args.results:return display(args.results)
    if not (R/'study/run.py').is_file():
        if (R/'results.json').is_file():return display(R/'results.json')
        p.error('Place results.json beside this script or use the extracted archive.')
    if (R/'SHA256SUMS').is_file():integrity()
    command(R,"checks/provenance.py")
    if args.train:return replay(args.train.resolve(),True,args.cache)
    if args.analyze:
        with tempfile.TemporaryDirectory(prefix='recheck-') as tmp:replay(Path(tmp),False,None)
    else:raw_checks(R)
if __name__=='__main__':main()
