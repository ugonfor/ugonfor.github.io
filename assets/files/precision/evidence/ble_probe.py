"""Which logit gaps change at 'That beasts shall trem | ble'?

From the experiment directory with input.txt and public/{60000,90000}/,
run python ble_probe.py . > ble-probe.json. No network access is needed.
See Question 4 for the input selection and the original environment.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"
import torch
import torch.nn.functional as F
from tokenizers import Tokenizer
from transformers import GPTNeoXForCausalLM

STEPS = {
    60000: ("36bad8985feff4f5a4f2103488968d41e53aabcd", "b81daa0fa54c3f7ec505fe7386ec0d6cc933dd54e5365b78c5e79a45cb6ec050"),
    90000: ("a46b38d7f705a32b531ad439520daad11e7a5b5e", "29bd26925d0de023abaedf6a017ac225c023db473f5ad4e249b7d1dd740a4a64"),
}
BLOCK, POS, TARGET = 13, 99, 934
PREFIX = "That beasts shall trem"


def check_file(path, expected):
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != expected:
            raise ValueError(f"Unexpected input at {path}")


def grad(scores):
    # The gradient is evaluated at each input, with no backward cast.
    x = scores.detach().double().requires_grad_()
    loss = F.cross_entropy(x[None, :], torch.tensor([TARGET]))
    g, = torch.autograd.grad(loss, x)
    oracle = x.detach().softmax(0)
    oracle[TARGET] -= 1
    torch.testing.assert_close(g, oracle, atol=3e-15, rtol=3e-13)
    return g


def angle(a, b):
    u, v = a / a.norm(), b / b.norm()
    return math.degrees(2 * math.atan2(float((u-v).norm()), float((u+v).norm())))


def read_scores(data, step):
    folder = data / "public" / str(step)
    check_file(folder / "model.safetensors", STEPS[step][1])
    check_file(folder / "config.json", "002050231a9b1ec3ac77aa6b9b3bbdc4d923f4068a7dd33b8da72a9bd6ad9a43")
    check_file(folder / "tokenizer.json", "c24618a1b3e6a38167beff1c72cffd126c3a66254347304b50547d12c5f25624")
    tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
    buf = (data / "input.txt").read_bytes()
    text = buf[len(buf)*9//10:].decode()
    ids = tokenizer.encode(text, add_special_tokens=False).ids
    start = int(torch.linspace(0, len(ids)-129, 16).long()[BLOCK])
    row = ids[start:start+129]
    if row[POS+1] != TARGET or not tokenizer.decode(row[:POS+1]).endswith(PREFIX):
        raise ValueError("Unexpected target or prefix")
    model = GPTNeoXForCausalLM.from_pretrained(
        str(folder), local_files_only=True, attn_implementation="eager",
        dtype=torch.float32).eval()
    with torch.no_grad():
        logits = model(torch.tensor([row[:-1]]), use_cache=False).logits[0, POS].clone()
    return tokenizer, logits


def run(data):
    torch.set_num_threads(2)
    torch.use_deterministic_algorithms(True)
    check_file(data / "input.txt", "86c4e6aa9db7c042ec79f339dcb96d42b0075e16b8fc2e86bf0ca57e2dc565ed")
    result = dict(model="EleutherAI/pythia-70m", block=BLOCK, position=POS,
                  context_suffix=PREFIX, target_id=TARGET, target="ble", checks=[])
    for step, (revision, _) in STEPS.items():
        tok, z = read_scores(data, step)
        stored = z.bfloat16().float()
        ids = z.topk(9).indices.tolist()
        for scores in (z, stored):
            values, indices = scores.topk(2)
            if indices[0] != TARGET or values[0] <= values[1]:
                raise ValueError("The expected token is not the unique winner")
        observed = {}
        ref = grad(z)
        def compare(label, x):
            g = grad(x)
            observed[label] = dict(angle_deg=angle(ref, g), norm_ratio=float(g.norm()/ref.norm()))
            return g
        rounded = compare("all", stored)
        target_only = z.clone()
        target_only[TARGET] = stored[TARGET]
        compare("target_only", target_only)
        other_only = stored.clone()
        other_only[TARGET] = z[TARGET]
        compare("non_target_only", other_only)
        if step == 90000:
            # Freeze the original order. Ranks 4–8 were chosen after inspecting this row.
            group = ids[3:8]
            if sorted(group) != (stored == 138).nonzero().flatten().tolist():
                raise ValueError("Unexpected tie group")
            subset = z.clone()
            subset[group] = stored[group]
            compare("ranks_4_to_8_only", subset)
            except_subset = stored.clone()
            except_subset[group] = z[group]
            compare("all_except_ranks_4_to_8", except_subset)
        tokens = [dict(rank=r, token_id=i, token=tok.decode([i]), fp32=float(z[i]),
                       bf16=float(stored[i]), g_before=float(ref[i]), g_after=float(rounded[i]))
                  for r, i in enumerate(ids, start=1)]
        result["checks"].append(dict(step=step, revision=revision, vocab_size=z.numel(),
                                     tokens=tokens, casts=observed))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    print(json.dumps(run(parser.parse_args().data), ensure_ascii=False, allow_nan=False, indent=2))
