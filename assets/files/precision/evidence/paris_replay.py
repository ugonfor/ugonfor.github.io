"""Run python paris_replay.py DATA OUT with Pythia-70M snapshots in DATA/public/STEP."""
import json
import math
from pathlib import Path
import sys

import torch
from tokenizers import Tokenizer
from transformers import GPTNeoXForCausalLM

PROMPT = "France: Paris\nItaly: Rome\n" * 2 + "France:"


def compare(ref, scores, target):
    z = scores.double().requires_grad_()
    loss = torch.nn.functional.cross_entropy(z[None], torch.tensor([target]))
    g, = torch.autograd.grad(loss, z)
    check = z.detach().softmax(0)
    check[target] -= 1
    torch.testing.assert_close(g, check, atol=3e-15, rtol=3e-13)
    if ref is None:
        return g
    u, v = ref / ref.norm(), g / g.norm()
    return dict(angle_deg=math.degrees(2*math.atan2(float((u-v).norm()), float((u+v).norm()))),
                norm_ratio=float(g.norm()/ref.norm()))


def replay(data, out):
    torch.set_num_threads(2)
    torch.use_deterministic_algorithms(True)
    out.mkdir(exist_ok=True, parents=True)
    rows = []
    for step in [0, 1000, 10000, 30000, 60000, 90000, 120000, 143000]:
        folder = data / 'public' / str(step)
        tok = Tokenizer.from_file(str(folder / 'tokenizer.json'))
        ids = tok.encode(PROMPT, add_special_tokens=False).ids
        target, = tok.encode(' Paris', add_special_tokens=False).ids
        model = GPTNeoXForCausalLM.from_pretrained(str(folder), local_files_only=True,
            attn_implementation='eager', dtype=torch.float32).eval()
        with torch.no_grad():
            z = model(torch.tensor([ids]), use_cache=False).logits[0,-1].clone()
        assert z.numel()==50304 and torch.isfinite(z).all()
        r = z.bfloat16().float()
        ref = compare(None, z, target)
        only = z.clone()
        only[target] = r[target]
        others = r.clone()
        others[target] = z[target]
        casts = {k:compare(ref, scores, target) for k,scores in
                 [('all',r),('target_only',only),('non_target_only',others)]}
        top = [[tok.decode([i]),i,float(z[i]),float(r[i])] for i in z.topk(4).indices.tolist()]
        rows.append(dict(step=step, top=top, ties=int((r==r.max()).sum()), casts=casts))
        z.numpy().astype('<f4').tofile(out / f'paris-{step}.f32')
    (out / 'paris-replay.json').write_text(json.dumps(dict(prompt=PROMPT, target=' Paris',
        target_id=target, checks=rows), indent=2)+'\n')


if __name__ == '__main__':
    replay(Path(sys.argv[1]), Path(sys.argv[2]))
