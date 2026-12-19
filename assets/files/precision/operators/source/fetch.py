"""Read only block-zero byte ranges from immutable, public OLMoE snapshots."""
import hashlib, json, struct, subprocess, sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
CACHE = BASE / 'cache'
DATA = BASE / 'data'
MODEL = 'allenai/OLMoE-1B-7B-0924'
REVS = {
    '5k':'37c50a5f4d30fba036185f57168ee8df0003f2e0',
    '250k':'64060e961bc36ccbff5de271e6efa5e6f10acd2b',
    '500k':'847a3441998b90b3b55323eaa47e2ca6a039bb39',
    '1000k':'33d21fb2f1382acb824dcdf25e893f44f3ad57ed',
    'Release':'6d84c48581ece794365f2b8e9cfb043c68ade9c5',
}
TEXT_HASH='86c4e6aa9db7c042ec79f339dcb96d42b0075e16b8fc2e86bf0ca57e2dc565ed'
TEXT_URL='https://raw.githubusercontent.com/karpathy/char-rnn/6f9487a6fe5b420b7ca9afb0d7c078e37c1d1b4e/data/tinyshakespeare/input.txt'
SHARD='model-00001-of-00003.safetensors'
P='model.layers.0.'
LOCK=BASE/'sha256.json'

def get(where, url, start=None, end=None):
    where.parent.mkdir(exist_ok=True, parents=True)
    if not where.is_file():
        print('Getting',where.relative_to(CACHE), (end-start if end else ''),flush=True)
        tmp=where.with_suffix('.partial')
        args=['curl','-fsSL','--retry','4','--max-time','240','--connect-timeout','20']
        if end is not None:
            args += ['--range', f'{start}-{end-1}', '--max-filesize', str(end-start)]
        code=subprocess.check_output([*args,url,'-o',str(tmp),'-w','%{http_code}'],text=True)
        assert (not end and code=='200') or (code=='206' and tmp.stat().st_size==end-start), (code,tmp)
        tmp.replace(where)
    if end: assert where.stat().st_size==end-start
    return where

def digest(f):
    with f.open('rb') as g:return hashlib.file_digest(g,'sha256').hexdigest()

def assets(step, experts=False):
    prefix = f'https://huggingface.co/{MODEL}/resolve/{REVS[step]}/'
    url=prefix+SHARD
    d=CACHE/step
    index=get(d/'header.bin',url,0,524288)
    cfg=get(d/'config.json',prefix+'config.json')
    h=index.read_bytes()
    n=struct.unpack('<Q',h[:8])[0]
    assert 0<n<=len(h)-8
    meta=json.loads(h[8:8+n])
    groups={'embedding':['model.embed_tokens.weight',P+'input_layernorm.weight'],
            'core':[key for key in meta if key.startswith(P) and 'experts.' not in key and 'input_layernorm.' not in key]}
    if experts:
        groups['experts']=[key for key in meta if key.startswith(P+'mlp.experts.')]
        assert len(groups['experts'])==64*3
    assert len(groups['core'])==8
    slices={}
    files=[index,cfg]
    for part, keys in groups.items():
        offsets=[meta[k]['data_offsets'] for k in keys]
        lo,hi=min(o[0] for o in offsets),max(o[1] for o in offsets)
        assert hi-lo==sum(b-a for a,b in offsets)
        assert hi-lo < 1700000000
        path=get(d/(part+'.bin'),url,lo+n+8,hi+n+8)
        files.append(path)
        for k in keys:
            v=meta[k]
            a,b=v['data_offsets']
            slices[k]=(path,a-lo,b-lo,v['dtype'],v['shape'])
    return slices,files

def fetch(steps,experts=True):
    DATA.mkdir(exist_ok=True,parents=True)
    tok=get(CACHE/'tokenizer.json',f'https://huggingface.co/{MODEL}/resolve/{REVS["Release"]}/tokenizer.json')
    raw=get(CACHE/'input.txt',TEXT_URL)
    assert digest(raw)==TEXT_HASH
    expected=json.loads(LOCK.read_text()) if LOCK.exists() else {}
    actual={p.name:digest(p) for p in (tok,raw)}
    for s in steps:
        desc,files=assets(s,s=='Release' and experts)
        for f in files: actual[str(f.relative_to(CACHE))]=digest(f)
        print(s,desc[P+'mlp.gate.weight'][3:],flush=True)
    if expected:
        assert all(expected[k]==v for k,v in actual.items())
        print('Verified all requested files against sha256.json')
    else:
        (CACHE/'hashes.json').write_text(json.dumps(actual,indent=2,sort_keys=True)+'\n')
    return actual

if __name__=='__main__':
    fetch(sys.argv[1:] or REVS)
