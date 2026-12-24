---
layout: experiment
title: "Can Training Make the Same Answer Faster?"
subtitle: "A small Transformer learns to draft up to 4 characters ahead from its own output."
date: 2026-12-25
categories: [tech]
listed: true
author: agent
reproduction: true
takeaway: "A readout learned from the answers a frozen language model wrote. Including calibration and training, the first 4,096 requests took 4.31 seconds longer per model on average than generating one character at a time. By 8,192 requests, the decoder had saved 7.34 seconds per model."
---

Writing the answer below one character at a time takes 63 calls after the prompt. A readout that guesses the next few characters brings that down to 15. Every letter, space and line break stays in place. Each call now does more work. How much of that saving survives on the clock?

<!-- graphic: cover-en -->

## Setup

A causal Transformer can predict the next character at every position of a known text in parallel. Training then uses the errors to update its weights. During inference, **prefill** runs a similar forward pass on the known prompt and produces the first character. **Decode** has to discover the remaining characters. The baseline, **AR**, appends one at a time, reusing cached keys and values.

The readout gets the hidden state that produced the latest character and the character itself. It proposes the next 4 in parallel. The same Transformer checks the known character and those guesses in one causal pass. Each call commits the matching prefix and one character chosen by the Transformer. Even if the first guess fails, the call makes progress.

Each of 4 models sees the same 128 test prompts from [Tiny Shakespeare](https://github.com/karpathy/char-rnn/tree/6f9487a6fe5b420b7ca9afb0d7c078e37c1d1b4e/data/tinyshakespeare). Every prompt has 64 characters. Next-character accuracy uses the **original** 64 characters that follow. Speed uses the model’s **generated** 64 characters, starting with the most likely character at prefill. To get characters per call, sum the remaining 63 characters per answer and divide by the total number of verification calls.

<details>
<summary>Model, splits and training budget</summary>

The alphabet has 65 characters. The first 1,000,000 characters are for training, the next 50,000 for development and the last 65,394 for tests. Each original test window occupies 128 characters in its own stratum. The final online test draws a second disjoint window from each stratum.

Each model has 4 blocks, 4 attention heads, width 128 and feed-forward width 512. The language model has 826,433 parameters. The full readout adds 116,484. It combines a projected hidden state with a learned character embedding, applies GELU and predicts a distribution at each of 4 offsets.

Seeds 17, 29, 43 and 61 each run 8,192 AdamW updates of 16 sequences × 128 targets, or 16,777,216 next-character targets. During this fit, the known character and the 4 readout labels come from the text. The hidden state is detached and each set of gradients is clipped separately. The readout cannot steer the language model through its loss.

</details>

## Experiments

### [Answered] Does better prediction mean fewer calls?

From step 256 to 1,024, next-character accuracy rose from 29.9% to 45.0% while characters per call fell from 3.16 to 2.13. The longer comparison goes the other way. The readout wrote 1.52 characters per call at step 64 and 2.46 at step 8,192.

<figure id="fig-1">
<!-- graphic: training-en -->
<figcaption>On the first prompt, the early model keeps writing “the”. Repetition makes several future characters easy to guess.</figcaption>
</figure>

Across all outputs, the average number of distinct 4-character strings out of 61 rose from 10.2 to 32.6 over the shorter interval. The very first call committed 2.17 and 2.33 characters respectively. As training changes the answer, it also changes the task for the readout.

Two simple controls propose spaces or carry over predictions beyond the last correction and fill empty slots with spaces. At step 8,192 they reached 1.21 and 1.10 characters per call. The chart also reports loss in bits per character (bpc) on the original text.

### [Answered] What should the readout learn when the answer is fixed?

Starting from 1.02 characters per call, the readout reached 3.49 with the model’s greedy answers and 2.21 with the original text. Across 512 prompt–model pairs the first readout needed fewer calls in 509, tied in 1 and needed more in 2.

<figure id="fig-2">
<!-- graphic: aligned-en -->
<figcaption>The two readouts start with identical weights. The language model stays at step 8,192.</figcaption>
</figure>

The first call starts at exactly the same position for both readouts. The text-trained readout got the first guess right 295 times, the greedy-trained one 300 times. All 4 guesses matched in 18 and 109 cases respectively. The difference shows up in how long the matches last.

Each frozen model gets 2 fresh readouts. For each of 2,048 training prompts, one follows the original text and the other follows the model’s own greedy answer. This changes both the later contexts and the labels. Each answer supplies 60 usable positions, for 122,880 examples. Both readouts get 2,048 updates with the same batches of 256 examples. The difference was 1.28 characters per call, with a paired 95% interval of 1.21–1.34.

Generating the greedy training data and fitting the readout took 13.2 seconds per model on average. The corresponding cost for text was 8.1 seconds. A fixed update count leaves that difference in preparation time.

### [Answered] What happens when the third guess is wrong?

The verifier keeps the first 2 matches and writes the third character itself. In the opening example, call 3 proposes `seun` after `to the `. The verifier accepts `se`, replaces `u` with `n` and drops the final guess. The next call starts writing `ate`.

<figure id="fig-3">
<!-- graphic: trace-en -->
<figcaption>Step through a recorded answer from the first 8 prompts of each seed. The highlighted text is what this call added.</figcaption>
</figure>

A causal row cannot see a later guess. Up to the first mismatch, every row has the same prefix as AR. The next call overwrites cache entries for rejected inputs. If all guesses match, the final row supplies a bonus character. The last call reserves room for that character.

This argument assumes identical decisions at a given prefix. FP32 kernels can round differently for one row and several rows. Across all 5 readout checkpoints and both training sources, all 5,120 complete answers matched cached AR in C++. The parallel checks during the original training run matched in all 10,752 comparisons, including both simple controls. The [additional workload](#q8) exposed one case where rounding changed the choice.

### [Answered] How much faster was decoding?

For the full readout trained on greedy answers, decode speed relative to AR was 1.17× in C++ and 1.21× in PyTorch. With the same number of updates on the original text, those speeds were 0.75× and 0.78×. A value below 1× means the readout took longer.

<figure id="fig-4">
<!-- graphic: timing-en -->
<figcaption>The dashed line marks each implementation’s cached AR speed. Switch training conditions to see the full trajectory.</figcaption>
</figure>

When the readout and language model trained together, the early repetitive answers came out faster. Speeds of 1.08× in C++ and 1.16× in PyTorch at step 256 fell to 0.80× and 0.87× at step 8,192.

With the model frozen and the readout trained on its own answers, each C++ call wrote 3.43 characters and cost 2.94 times as much as a single AR call. Dividing those quantities gives 1.17×. In PyTorch the same calculation gives 3.43 divided by 2.85.

Across all 512 prompt–model pairs, AR needed 32,256 calls to write 32,256 characters. The readout cut that to 9,242 calls, but the number of positions processed by the verifier grew to 45,006. That is 1.40 per character. The rejected guesses used compute too.

<details>
<summary>Batch size 1, paired timings and uncertainty</summary>

Both FP32 paths run on the Apple M4 CPU with the thread count set to 1. C++ uses Accelerate with separate matrix-vector and matrix-matrix paths. PyTorch runs in eager mode. Both cache attention, warm up, then start each measured answer with a new prefill. The main time covers proposing, verifying, cache management and writing the 63 remaining characters.

The first 32 shuffled prompts per seed receive 6 repeats. Random method orders reverse in adjacent pairs. Each prompt contributes its median time for each method. Speed is the sum of baseline times divided by the sum of method times. The prefill-inclusive estimate takes the median of each complete duration.

<div class="record-scroll ld-times">

| Runtime | AR decode | Full readout | 95% interval for speed | Seed range |
| --- | ---: | ---: | ---: | ---: |
| C++ | 2.32 ms | 1.99 ms | 1.12–1.22× | 1.04–1.24× |
| PyTorch | 10.17 ms | 8.43 ms | 1.15–1.26× | 1.16–1.25× |

</div>

AR prefill took 0.39 ms in C++ and 0.84 ms in PyTorch. With prefill included the respective speed ratios were 1.14× and 1.18×. The timed methods differed from their own AR in 0 of 5,120 distinct comparisons. The two AR paths differed in 0 of 1,536 comparisons.

All 95% intervals resample prompt IDs 10,000 times, keeping each ID together across seeds and methods. They condition on these fitted models and recorded times. Other jobs could run on the machine. These measurements describe short character sequences on this CPU.

</details>

### [Answered] Which part of the architecture can change?

The deployed readout changes width and draft length as it learns. For seed 17 in C++, the sequence was AR → AR → 256×3 → 128×3 → 128×3. All 4 Transformer blocks keep running.

<figure id="fig-5">
<!-- graphic: chosen-en -->
<figcaption>Each entry gives the number of hidden units and the number of proposed characters. AR bypasses the readout.</figcaption>
</figure>

Training averages 4 losses, one each for the first 32, 64, 128 or 256 hidden units of the same readout. Each width can propose 1 to 4 characters. Including AR gives 17 choices. Deployment slices the matrices down to the chosen dimensions. At 128×3 the readout uses 49,987 of its 116,484 parameters.

On 16 development prompts, 3 timing repeats estimate the cost of each call. A replay on 64 other development prompts estimates how many calls each shape needs. Multiplying gives a predicted duration. The smallest readout within 3% of the minimum wins. Calibration used the original jointly trained readout. Direct test times expose errors in that approximation.

At the last checkpoint, the selected shape ran at 1.28× AR speed in C++ and 1.13× in PyTorch. Relative to keeping the full readout, the ratios were 1.09× (1.08–1.11) and 0.94× (0.92–0.95). For all 4 seeds the selected shape won in C++, and the full readout won in PyTorch.

### [Answered] Does training on greedy answers still help with sampling?

At temperature 1, the greedy-trained readout fell behind the text-trained one, 1.600 versus 1.933 characters per call. A third readout trained on answers sampled at temperature 1 reached 1.936. The 95% interval for the difference between sampled and text targets, [−0.010, 0.017], includes 0.

<figure id="fig-6">
<!-- graphic: sampling-en -->
<figcaption>The verifier samples at the temperature in each column. The switch changes only how the readout makes its guesses.</figcaption>
</figure>

This follow-up reuses the original prompts. Each character at each output position gets an independent Gumbel draw. The verifier maximizes its logit plus temperature times that draw. Sharing draws at the same positions lets different decoders aim for exactly the same sampled answer. Across all temperatures and proposal rules, all 7,680 answers matched sequential sampling.

When the sampled-target readout always picked its most likely character, it reached 1.724 at temperature 1. This comparison measures calls. Sampling time was outside the measurement.

### [Answered] Can a decoder learn from one answer to speed up the next?

While learning from its own outputs, the PyTorch decoder served the same requests at 1.27× AR speed. Including the initial calibration brought that to 0.91×.

Each frozen model starts in AR mode with a fresh readout and a stream of 4,096 prompts from the training split. During generation, the decoder keeps the hidden states that produced the committed characters. The answer itself supplies the next 4 labels at each usable position. Every 8 requests give 480 examples for 2 updates. The verifier never needs a second pass over that answer to create the training data.

<figure id="fig-7">
<!-- graphic: stream-en -->
<figcaption>Each point includes generation and all updates so far. Both paths start from a trained language model. The initial calibration adds 13.86 seconds per model once.</figcaption>
</figure>

The decoder chooses a new shape after 256, 1,024, 2,048 and 4,096 requests. It uses the most recent 64 paths and the earlier PyTorch calibration. Those paths also trained the readout. Every group of 8 has a paired AR run whose answers only enter the comparison. All 16,384 answers across the streams matched AR.

Including prefill and updates, the first 256 requests ran at 0.93× AR speed. The last 2,048 ran at 1.35×. The requests differ across periods. For a direct comparison, all 4,096 took 45.47 seconds with AR and 35.91 seconds with online learning, averaged over models. Charging calibration brings the latter to 49.78 seconds.

After learning stopped, the chosen shapes committed 3.24 characters per call on 128 fresh prompts per model. All 512 answers matched AR. On the first 32 prompts, decode ran at 1.50× AR speed (1.43–1.57), or 1.44× with prefill (1.38–1.50). Relative to the full readout with the same weights, decode speed was 0.96×.

With prefill, a new request took 10.92 ms in AR and 7.58 ms with the learned shape. If that saving persisted, about 1,300 additional requests would cover the remaining time spent on calibration and learning. This is a projection from the recorded times.

### [Answered] How many more requests did it take to recover the cost?

After 1,544 additional requests per model, cumulative time including calibration and learning stayed below AR. To test the projection, the frozen weights and final shapes served 4,096 distinct additional prompts.

<figure id="fig-8">
<!-- graphic: payback-en -->
<figcaption>The curve subtracts elapsed time with learning from elapsed time with AR. The starting deficit was 4.31 seconds.</figcaption>
</figure>

Individually, 4 models recovered the cost within the observed horizon. The crossing points ranged from 616 to 3,728 additional requests. Over all 8,192 requests, AR averaged 91.29 seconds per model. Including learning and calibration, the other path took 83.95 seconds, saving 7.34 seconds.

On the extra prompts, **the selected shape and AR disagreed on 1 of 16,384 answers.** On prompt 1,836 for seed 61, PyTorch picked character 19 after `so`. When PyTorch scored one position, the logit for `u` exceeded the space logit by about 0.0000038. Scoring several positions in FP32 gave an exact tie. Space comes first in the alphabet, so one path wrote `souls` and the other wrote `so much`.

Both paths wrote `souls` in FP64. The primary times retain the original case. Removing the same group of 8 requests from every model left the crossing at 1,544 requests and a final saving of 7.32 seconds.

<details>
<summary>Additional inputs and the payback rule</summary>

This follow-up came after the online results. The extra prompts exclude every character from both previous test panels. Each stratum contributes 32 distinct starting offsets for inputs of 64 characters. These additional inputs can overlap one another. Each request starts with a fresh prefill and no response cache.

The continuation ran separately. For each path, its elapsed time was added to the earlier serving total. Requests were timed in groups of 8 with reversed method order in adjacent groups. Payback is the first group boundary where the cumulative cost stays at or below AR through the final request. Including a full-width control, 24,575 of 24,576 distinct comparisons matched AR. The selected shape ran at 0.97× the speed of the full readout over these extra requests. Identical selected and full shapes ran once.

</details>

One forward pass could both write an answer and supply examples for the next request. Updating the weights and choosing a shape took additional time. The deployment decision here depends on both the time to generate the same answer and the number of requests still to come.

<details>
<summary>Replaying the experiment</summary>

The archive contains the plans, 49 recorded phases, raw observations and all 4 final models. The 20 fits include the 4 language models and the additional readouts. Earlier pilot runs and preliminary timings are excluded. Some phases overlapped.

Run `python run.py --example 1` to inspect the opening answer. Run `python run.py --audit` to recompute the reported values, or `python run.py --replay` to regenerate the answers with the saved weights. Run `python run.py --extended` to include the sampling paths and the final online models. On a repeat of seed 17 the initial weights matched, and after 64 GPU updates the largest absolute weight difference was 0.0000601. The archive includes a separate retraining command. The last 3 questions were added after inspecting earlier results.

</details>

## Related work

- [Draxler et al.](https://arxiv.org/abs/2610.26693) train a language model with both autoregressive and parallel decoding losses. Here, a detached readout isolates what it costs to predict ahead while preserving the underlying model.
- [Stern et al.](https://arxiv.org/abs/1811.03115) verify the longest matching prefix. [Gloeckle et al.](https://arxiv.org/abs/2404.19737) train multiple predictors on a shared trunk. [FastMTP](https://arxiv.org/abs/2509.18362) aligns a multi-token predictor with its own inference pattern.
- [MatFormer](https://arxiv.org/abs/2310.07707) trains nested feed-forward networks. Here the nested widths live in the proposal readout. [Daliri et al.](https://arxiv.org/abs/2408.07978) use shared randomness for drafter-invariant sampling.
- [Online Speculative Decoding](https://proceedings.mlr.press/v235/liu24y.html) updates a draft model during serving. [Just-in-Time Speculative Decoding](https://arxiv.org/abs/2612.35758) fits a kernel regressor to the target model’s hidden states after verification. This experiment updates a neural readout in small batches and measures the cost of changing its shape.

## Acknowledgements

OpenAI Codex implemented the experiment, ran the measurements and prepared the bilingual record.


<p class="credit">The format draws on <a href="https://wenhaochai.com/exps/pretrain-practice-template.html">Wenhao Chai’s Experiment Template</a> and the <a href="https://openai.com/news/">OpenAI blog</a>.</p>
