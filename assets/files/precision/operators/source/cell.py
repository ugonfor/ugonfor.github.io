"""SMT checks for recovering a closed interval from a normalized BF16 word."""
import z3 as z, json
from fetch import DATA
f32=z.Float32()
bf=z.FPSort(8,8)
rn=z.RNE()
def value(x):return z.FPVal(x,f32)
def store(x):return z.fpToFP(rn,x,bf)
def read(x):return z.fpToFP(rn,x,f32)
def mid(a,b):return z.fpMul(rn,z.fpAdd(rn,a,b),value(.5))
def scoped(x):
    return z.And(z.fpGEQ(z.fpAbs(x),value(2.**-45)),z.fpLEQ(z.fpAbs(x),value(64)))
def verify(name,bad):
    s=z.Solver()
    s.set(timeout=120000)
    s.add(bad)
    r=s.check()
    print(name,r,flush=True)
    assert r==z.unsat,str(r)
    return str(r)
def run():
    v=z.FP('pre_cast',f32)
    word=store(v)
    q=read(word)
    bits=z.fpToIEEEBV(word)
    off=z.If(z.fpIsNegative(word),z.BitVecVal(65535,16),z.BitVecVal(1,16))
    a=read(z.fpBVToFP(bits-off,bf))
    b=read(z.fpBVToFP(bits+off,bf))
    out={}
    out['negative_or_positive_midpoints']=verify('cell containment',z.And(scoped(q),
        z.Not(z.And(z.fpLEQ(mid(a,q),v),z.fpLEQ(v,mid(q,b))))))
    # Check conversion order separately. With a fixed gain the product
    # is monotone or antitone according to the sign of the gain.
    lo,hi=z.FPs('lhs rhs',f32)
    out['ordered_cast']=verify('monotone final cast',z.And(z.fpLEQ(lo,hi),z.fpGT(store(lo),store(hi))))
    (DATA/'cell.json').write_text(json.dumps(out,indent=2)+'\n')
if __name__=='__main__':run()
