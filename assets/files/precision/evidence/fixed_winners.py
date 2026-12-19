"""From winner-positions.csv compute the paired comparison. Standard Python only.
Each angle is within a checkpoint, comparing the direct BF16 cast with FP32.
"""
import csv
from pathlib import Path
from statistics import median

root = Path(__file__).resolve().parent
data = {}
with (root/'winner-positions.csv').open() as f:
    for r in csv.DictReader(f):
        step, b, j = [int(r[k]) for k in ('step','block','position')]
        a,c,qa,qc = [float(r[k]) for k in ('first','second','first_bf','second_bf')]
        assert a>c and qa>=qc and (qa>qc)==bool(int(r['unique_after']))
        assert int(r['turn_above_one'])==(float(r['turn_deg'])>1)
        assert (b,j) not in data.setdefault(step,{})
        data[step][b,j] = r
assert len(data)==8 and all(len(v)==2048 for v in data.values())
early,late = data[60000],data[90000]
pairs=[]
for k in sorted(early):
    a,b = early[k],late[k]
    assert a['label']==b['label']
    if a['unique_after']==b['unique_after']=='1' and a['first_id']==b['first_id']:
        pairs.append(dict(block=k[0],position=k[1],label=int(a['label']),winner_id=int(a['first_id']),
                         early_deg=float(a['turn_deg']),late_deg=float(b['turn_deg'])))
assert len(pairs)==1046
def dump(name,rows):
    with (root/name).open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=rows[0],lineterminator="\n" if name=="paired-summary.csv" else "\r\n")
        w.writeheader()
        w.writerows(rows)
dump('paired-positions.csv',pairs)
out=[]
for step,key in [(60000,'early_deg'),(90000,'late_deg')]:
    vals=[r[key] for r in pairs]
    out.append(dict(step=step,n=len(vals),median_deg=median(vals),
               **{'gt_'+str(c):sum(x>c for x in vals) for c in (1,5,10,2.07)}))
assert [[x['gt_1'],x['gt_5'],x['gt_10']] for x in out]==[[5,0,0],[1010,78,1]]
# The angle in the proof is used here as a reporting threshold for the same pairs.
# No premise of that proof is inferred from the measured angle.
larger = [r for r in pairs if r['late_deg'] > r['early_deg']]
above = [r for r in pairs if r['late_deg'] > 2.07]
assert max(r['early_deg'] for r in pairs) < 2.07
assert all(r['late_deg'] > r['early_deg'] for r in above)
assert [r['gt_2.07'] for r in out] == [0, len(above)]
assert (len(larger), len(above), len(larger) - len(above)) == (1045, 666, 379)
assert sum(r['late_deg'] < r['early_deg'] for r in pairs) == 1
print('Above 2.07 degrees at step 90000:', len(above))
print('Increased but still at or below 2.07 degrees:', len(larger) - len(above))
dump('paired-summary.csv',out)
print(out)
print('Strictly larger angle at the later checkpoint:',sum(r['early_deg']<r['late_deg'] for r in pairs))
