# Four precision experiments beyond the loss

These files accompany questions 8–11 of *The Illusion of Precision*. They cover RMSNorm, rotary position embeddings, top-8 routing and AdamW. The original loss experiments and the original Pythia data remain separate.

한영 실험 기록의 질문 8~11에 해당한다. 재현에 필요한 공개 모델의 첫 블록 가중치는 포함하지 않았다. 인터넷 없이 저장된 결과를 확인하려면 아래 첫 번째 명령만 실행하면 된다. 전체 재실행은 원본을 보존하도록 별도 폴더에서 진행한다.

## Check the stored evidence offline

Run this from the directory containing this file. Python 3.11 or later is sufficient. The script checks the manifest, recomputes counts from token positions and per-step records, and checks the summaries against the solver and Lean logs. It does not retrain the models or rerun Lean.

    python3 source/audit.py

The readings in the article combine two populations. Keep them separate.

| Panel | Unit | Data |
|---|---|---|
| Primary | 16 passages × 128 positions per snapshot | [Counts at five snapshots](data/operators.csv), [release rows](data/positions-Release.csv), [offsets](data/rope.csv) |
| Disjoint continuation | 240 other passages × 128 positions at release | [Full panel](data/holdout.csv), [medians](data/holdout.json), [198 ties](data/fallback.csv), [FP32 exceptions](data/fp32-cases.json) |
| Training | 5 seeds × 2 learning rates × 5 arms, 1,200 updates each | [Curves](data/adam-training.csv), [paired results](data/adam-stats.json), [per-step gain proposals](data/gain-trace.csv) |
| Formal checks | Real inequalities and individual bit-level operations | [Lean source](source/Operators.lean), [Lean report](data/lean-check.txt), [SMT source](source/checks.py), [SMT results](data/checks.json) |

## Replay from the public inputs

Run in a new directory with a copy of the source and hash lock. The measured environment was Python 3.14.2 with two CPU threads per training process, PyTorch 2.16.0, Transformers 4.57.6, tokenizers 0.22.2, NumPy 2.5.5 and z3-solver 5.5.0.0. A recent curl with byte-range support is needed. The model fetch transfers roughly 2 GB. CPU backends and library versions can change reductions, ties and the individual rare cases.

    mkdir fresh
    cp -R source requirements.txt sha256.json fresh/
    cd fresh
    python3 -m venv .venv
    . .venv/bin/activate
    python -m pip install -r requirements.txt
    python source/fetch.py
    python source/replay.py
    python source/holdout.py
    python source/position.py
    python source/fallback.py
    python source/certify.py
    python source/cell.py
    python source/checks.py
    python source/train.py
    python source/trace.py

To reproduce the proof, use a checkout of mathlib v4.24.0 with the matching Lean version. Starting from the fresh directory, set MATHLIB to the absolute path of that checkout.

    here="$PWD"
    (cd "$MATHLIB" && lake exe cache get)
    (cd "$MATHLIB" && lake env lean "$here/source/Operators.lean") > data/lean-check.txt
    python source/audit.py

On an exact rerun, the final command regenerates the paired training summary. The supplied manifest applies to the original archived files. On different devices, compare raw CSV rows and record any changes before interpreting an assertion failure. This package contains only the new experiments. The HTML article provides the earlier scripts separately.

## How to interpret the comparisons

* [OLMoE-1B-7B-0924](https://huggingface.co/allenai/OLMoE-1B-7B-0924) is used only through its first transformer block. [fetch.py](source/fetch.py) pins five snapshots and downloads the relevant byte ranges from the first safetensors shard. The 64 expert MLPs are loaded at release only. The [hash lock](sha256.json) covers the selected ranges, tokenizer, configs and public [Tiny Shakespeare text](https://github.com/karpathy/char-rnn/tree/6f9487a6fe5b420b7ca9afb0d7c078e37c1d1b4e/data/tinyshakespeare). The first 16 disjoint windows use the same selection rule as the loss experiments. The second panel starts after each 129-token window and takes 16 additional nonoverlapping 128-token windows from each of 15 gaps. The context resets at the start of each window. The word “holdout” in filenames means disjoint positions in this diagnostic, with no guarantee about the original model’s training set.
* [block.py](source/block.py) checks the FP32 router scores against eager Transformers, then performs one combined BF16 comparison up to the gate. [replay.py](source/replay.py) separately varies the post-attention norm, the position offset and the score write. These are three distinct interventions. Counts overlap. None are a decomposition of the combined BF16 run. Position IDs, blocks and expert IDs are zero-based. Expert ranks are one-based.
* RMSNorm uses the same BF16 input, learned scale and epsilon 1e-5. “Early” rounds both the normalized vector and final product. “Late” rounds only the product. The upstream vector is the BF16-rounded row difference for the FP64 eighth and ninth gate rows at that position. The angles use a fixed vector and PyTorch cast backward. The FP64 gradient and reference outputs start with the same representable input and scale.
* [certify.py](source/certify.py) predicts raw-score membership from the stored normalized BF16 vector, the gain and the gate alone. [cell.py](source/cell.py) checks the neighboring-midpoint enclosure via SMT for a nonzero bounded magnitude. It leaves rows containing zero undecided. [Per-row certification](data/precheck.csv) and the [coverage table](data/precheck-summary.csv) distinguish a failure to certify from an observed change. A negative slack does not imply a switch. The real interval and comparison lemmas assume the score error is bounded. I use the standard FP32 allowance with 2,048 roundings, no overflow or underflow, no reduced internal products and unit roundoff 2⁻²⁴. Input intervals are rounded out to a 2⁻²¹ grid. The implementation checks the integer sum budget before its binary64 matrix multiplies. This program and the BLAS kernel are not formally verified. The implementation compares with the alternate branch only after the interval decision.
* RoPE uses the same quantized Q and K in both paths. A shift moves both query and key positions. The table and the two products and sum are BF16 for full_bf. Scores, attention probabilities and downstream projections use FP32. The fp64 control uses FP64 through attention probabilities, then FP32. The separate [case replay](source/position.py) includes full FP32 inputs and rechecks rare switches using FP64 from the rotation to the scores at the gate. Only ids_bf deliberately rounds position IDs. The offset stays within 4,096 positions. TV is half of the row-wise L1 probability distance. Head-row maxima exclude ties on both sides.
* For the gate-only comparison, use the same FP32 hidden state and gate matrix, with one optional write of scores to BF16 and back. Both paths apply FP32 softmax and torch.topk. Membership ignores order. A tie need not produce a different route. [fallback.py](source/fallback.py) compares CPU, lower-ID and higher-ID policies, restores the selection from the stored FP32 scores, and separately recomputes the projection at tied rows. Recovery of members does not guarantee recovery of probabilities. The mixture uses actual expert outputs and does not renormalize the selected probabilities. Relative changes divide by the original vector norm, before or after adding the residual as indicated. No model-quality metric is inferred from a changed route.
* The AdamW experiment is a separate 240,288-parameter character model, with two blocks, RMSNorm, learned positions, width 96, three heads and no dropout. All parameters share decay 0.1. AdamW uses beta values 0.9 and 0.999, epsilon 1e-8, foreach and fused off. Moments, gradients and compute stay FP32. Four arms read parameters after BF16 rounding and widening. Writeback also discards the residual after every optimizer step. Gain_only and matrix_only keep FP32 master weights only for the named group. Master keeps them for every group. The fifth arm, fp32, reads FP32 as well. Every seed uses matched initialization and minibatches across all arms. Delta_deg compares a proposal against the visible change in model weights for an update. It is distinct from a logit-gradient angle.
* The scalar zero-gradient control additionally tests native CPU AdamW on BF16 parameters. Real-number bounds use weighted Cauchy–Schwarz. The squared coefficient bound is evaluated for all steps in [checks.py](source/checks.py) with exact rational arithmetic. The Lean implication assumes a bound on any extra implementation error. It does not certify the floating-point optimizer kernel. [trace.py](source/trace.py) independently reruns the ten writeback trainings to compare the actual gain proposals with the BF16 cell, checking recorded losses and update statistics. Z3 covers exact RNE casts and fixed operations. It does not model transcendental libraries, GEMMs or end-to-end model quality.
