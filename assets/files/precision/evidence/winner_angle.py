"""Run after run.py all, in the directory containing public/, checkpoints/, input.txt and run.py.
Usage: python winner_angle.py <output directory>. Only local files are used.
"""
import argparse, csv, hashlib, json, sys
from pathlib import Path
import torch
from transformers import GPTNeoXForCausalLM
from tokenizers import Tokenizer

sys.path.insert(0, str(Path.cwd()))
import run
run.Tokenizer = Tokenizer
def export(path, records):
    with path.open("w",newline="") as f:
        w=csv.DictWriter(f,fieldnames=records[0])
        w.writeheader()
        w.writerows(records)

@torch.no_grad()
def study(step, rows):
    folder = Path('public')/str(step)
    with (folder/'model.safetensors').open('rb') as f:
        assert hashlib.file_digest(f,'sha256').hexdigest()==run.REVISIONS[step][1]
    model = GPTNeoXForCausalLM.from_pretrained(str(folder),local_files_only=True,
                    attn_implementation='eager',dtype=torch.float32).eval()
    with open(f'checkpoints/direction-{step}.csv') as f:
        orig = {(int(r['block']),int(r['position'])):r for r in csv.DictReader(f) if r['path']=='raw'}
    result=[]
    for b,row in enumerate(rows):
        z=model(row[None,:-1],use_cache=False).logits[0]
        rounded=z.bfloat16().float()
        vals,ids=z.topk(2,dim=1)
        stored=rounded.gather(1,ids)
        wins=rounded.topk(2,dim=1)
        # Check whether the top token is unique after rounding, independently of argmax tie-breaking.
        remains=(wins.values[:,0]>wins.values[:,1])&(wins.indices[:,0]==ids[:,0])
        assert torch.equal(remains, stored[:,0]>stored[:,1])
        assert torch.isfinite(z).all() and (vals[:,0]>=vals[:,1]).all()
        y=row[1:]
        theta=run.angles(run.direction(z,y),run.direction(rounded,y))[0]
        for j,(v,w,x,s,a) in enumerate(zip(vals.tolist(),stored.tolist(),ids.tolist(),remains.tolist(),theta.tolist())):
            r=orig[(b,j)]
            assert int(r['label'])==y[j].item() and abs(a-float(r['forward_observed_deg']))<1e-7
            result.append(dict(step=step,block=b,position=j,label=int(r['label']),first_id=x[0],
                second_id=x[1],first=v[0],second=v[1],first_bf=w[0],second_bf=w[1],
                unique_before=int(v[0]>v[1]),unique_after=int(s),new_tie=int(v[0]>v[1] and not s),
                turn_deg=a,turn_above_one=int(a>1),certified=int(r['weighted_certified_one_degree']=='True')))
    assert len(result)==len(orig)==2048
    previous=json.loads(Path(f'checkpoints/pythia-{step}.json').read_text())
    assert sum(x['new_tie'] for x in result)==previous['ties']
    assert all(not (x['certified'] and x['turn_above_one']) for x in result)
    return result

def main(out):
    out.mkdir(parents=True,exist_ok=True)
    rows=run.probe()
    summary=[]
    detail=[]
    for step in sorted(run.REVISIONS):
        data=study(step,rows)
        kept=[x for x in data if x['unique_before'] and x['unique_after']]
        same_turn=sum(x['turn_above_one'] for x in kept)
        count=lambda k:sum(x[k] for x in data)
        ss=dict(step=step,n=len(data),pre_existing_ties=len(data)-count('unique_before'),new_ties=count('new_tie'),
            unique_winner_preserved=len(kept),turn_gt_1=count('turn_above_one'),
            unique_and_gt_1=same_turn,unique_and_gt_5=sum(x['turn_deg']>5 for x in kept),
            unique_and_gt_10=sum(x['turn_deg']>10 for x in kept),
            new_tie_and_gt_1=sum(x['new_tie']*x['turn_above_one'] for x in data),
            share_gt_1_among_unique=same_turn/len(kept))
        assert len(kept)+ss['pre_existing_ties']+ss['new_ties']==len(data)
        print(ss,flush=True)
        detail+=data
        summary.append(ss)
    export(out/'winner-positions.csv',detail)
    export(out/'winner-summary.csv',summary)
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path)
    main(parser.parse_args().out)
