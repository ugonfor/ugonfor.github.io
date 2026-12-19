"""Validate the tie-only recheck on the second panel and compare deterministic policies."""
import torch,json,csv
from block import Block,DATA,route,K,bf,changed,write_csv,F,rows
from holdout import second_rows

@torch.no_grad()
def run():
    orig=list(csv.DictReader((DATA/'holdout.csv').open()))
    positions=[int(v['source_index']) for v in orig]
    records=[]
    for j,(idx,ids) in enumerate(second_rows()):
        m=Block('Release',ids)
        g=m.logits
        q=bf(g)
        selected,tie,_=route(q)
        gold,t0,_=route(g)
        assert not t0.any()
        # Re-evaluate only rows with a tied 8/9 boundary from retained scores.
        retake=selected.clone()
        if tie.any():retake[tie]=route(g[tie])[0]
        assert torch.equal(retake,gold)
        rescored=selected.clone()
        if tie.any():rescored[tie]=route(F.linear(m.hidden[tie],m.gate))[0]
        # A new matmul need not use the same reduction order as the full batch.
        low=q.argsort(descending=True,stable=True)[:,:K].sort(-1).values
        high=(63-q.flip(dims=[1]).argsort(descending=True,stable=True)[:,:K]).sort(-1).values
        assert torch.equal(changed(low,high),tie)
        assert not changed(selected,gold)[~tie].any()
        for i in tie.nonzero().flatten().tolist():
            row=orig[j*2048+i]
            assert int(row['source_index'])==int(idx.flatten()[i]) and int(row['cast_tie'])
            assert bool(int(row['swap']))==bool((selected[i]!=gold[i]).any())
            rec=dict(block=row['block'],position=row['position'],source_index=row['source_index'])
            for name,x in [('cpu',selected),('low_id',low),('high_id',high),('retained',retake),('regenerated',rescored)]:
                rec[name]=int((x[i]!=gold[i]).any())
            records.append(rec)
    assert len(records)==sum(int(v['cast_tie']) for v in orig)
    write_csv('fallback.csv',records)
    print(len(records),{k:sum(v[k] for v in records) for k in ['cpu','low_id','high_id','retained','regenerated']})
if __name__=='__main__':run()
