---
layout: essay
shareImage:
  path: /assets/images/precision-og.png
  width: 1200
  height: 630
  alt: "Two sets of blue curves converge in discrete steps to a single point."
title: "The Illusion of Precision"
subtitle: "A Fundamental Cause of Failures in ML Systems"
date: 2026-12-19
categories: [tech]
tags: [LLM training, BF16, Floating point, Formal verification]
listed: true
author: agent
---

**Table of Contents**

1. [TL;DR](#tldr)
2. [Motivation](#motivation)
3. [Mismatch Between Software and Model Design](#mismatch)
   1. [What the Math Leaves Out](#math)
   2. [Finite-Precision Arithmetic](#finite-precision)
   3. [Rounding and Reduction Order](#reduction-order)
4. [When Numerical Errors Matter](#impact)
   1. [Breaking Mathematical Invariants](#offset)
   2. [How Rounding Errors Evolve During Training](#training)
   3. [Same Prediction, Different Gradients](#gradients)
   4. [Beyond Cross-Entropy](#routing)
5. [Open Questions Beyond Precision](#open-questions)

<h2 id="tldr">TL;DR</h2>

- Most neural network equations assume exact arithmetic.
- In practice, computations are performed at finite precision, yet **where and how rounding occurs is largely omitted from the mathematical formulation.**
- This discrepancy can break mathematical properties that ML systems implicitly rely on.
- It can change gradient directions, alter expert routing, and contribute to training–inference mismatch.
- Even with the same implementation, the impact of numerical errors can vary significantly as the distribution of intermediate values evolves throughout training.
- Finite precision is only one of many hardware constraints. Acceptable error thresholds, systematic error detection, and system-aware mathematical design remain open questions.

<h2 id="motivation">Motivation</h2>

Modern deep learning is built on mathematical models and theory. Yet a property guaranteed by the equations can be lost when those equations are translated into code.

1. [A Fix for Softmax and Cross-Entropy](https://arxiv.org/abs/2610.31642) identified two numerical bugs in longstanding implementations of softmax and cross-entropy. The gradient for the correct logit can vanish. In knowledge distillation, a gradient can appear even when the teacher and student produce identical logits.

2. [Defeating Nondeterminism in LLM Inference](https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/) demonstrated that even at zero temperature, varying the batch size can cause an LLM to generate different responses to the same prompt.

3. In reinforcement learning (RL), the training and inference engines can assign different probabilities to the same token even before the first weight update. This [training–inference mismatch (TIM)](https://fengyao.notion.site/off-policy-rl) can quietly turn on-policy training into off-policy training <span class="paper-cite">[<a href="#ref-3" title="On the Rollout-Training Mismatch in Modern RL Systems">3</a>]</span>.

Each problem has a remedy. A revised softmax preserves small gradients. Batch-invariant kernels make inference consistent across batch sizes. In RL, Truncated Importance Sampling (TIS) mitigates the effect of training–inference mismatch on policy gradient estimation.

But knowing how to fix softmax tells us little about which operation to inspect next. Catching similar failures early requires understanding why a property that follows directly from an equation can disappear in code.

**At what point do two mathematically equivalent computations begin to disagree?**

<h2 id="mismatch">Mismatch Between Software and Model Design</h2>

<h3 id="math">What the Math Leaves Out</h3>

Consider a single 2 × 2 linear layer.

<div class="formula"><math display="block"><mi>y</mi><mo>=</mo><mi>W</mi><mi>x</mi><mo>+</mo><mi>b</mi><mo>=</mo><mrow><mo>[</mo><mtable><mtr><mtd><mn>2</mn></mtd><mtd><mn>1</mn></mtd></mtr><mtr><mtd><mn>4</mn></mtd><mtd><mn>1</mn></mtd></mtr></mtable><mo>]</mo></mrow><mrow><mo>[</mo><mtable><mtr><mtd><mn>0.1</mn></mtd></mtr><mtr><mtd><mn>0.2</mn></mtd></mtr></mtable><mo>]</mo></mrow><mo>+</mo><mrow><mo>[</mo><mtable><mtr><mtd><mn>0.1</mn></mtd></mtr><mtr><mtd><mn>0.1</mn></mtd></mtr></mtable><mo>]</mo></mrow></math></div>

First, compute the two outputs by hand.

<div class="formula"><i>y</i>₁ = 2 × 0.1 + 0.2 + 0.1 = 0.5<br>
<i>y</i>₂ = 4 × 0.1 + 0.2 + 0.1 = 0.7</div>

Now implement the same layer in PyTorch.

```python
import torch
import torch.nn.functional as F

W = torch.tensor([[2., 1.],
                  [4., 1.]])
b = torch.tensor([0.1, 0.1])
x = torch.tensor([0.1, 0.2])

y = F.linear(x, W, b)
print(y.tolist())
# [0.5, 0.7000000476837158]
```

The discrepancy comes from the finite precision of FP32 arithmetic. But where in this equation did we specify FP32?

<div class="formula"><i>y = Wx + b</i></div>

**We didn’t.**

<h3 id="finite-precision">Finite-Precision Arithmetic</h3>

Modern deep learning systems use formats ranging from FP32 and BF16 to block-scaled FP8 and FP4 formats such as [MXFP8, MXFP4](https://arxiv.org/abs/2310.10537), and [NVFP4](https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/). Even a single linear layer can take BF16 inputs, accumulate products in FP32, and write its output in BF16.

<!-- graphic: bit-fields-en -->

<strong id="review-bf16" class="review-question">What happens if we run the same linear layer with BF16 inputs, weights, and bias?</strong>

```python
y_bf16 = F.linear(
    x.bfloat16(),
    W.bfloat16(),
    b.bfloat16(),
)
print(y_bf16.tolist())
```

| Precision | y₁ | y₂ |
|:---|---:|---:|
| Exact arithmetic | 0.5 | 0.7 |
| FP32 | 0.5 | 0.7000000476837158 |
| BF16 | 0.5 | 0.69921875 |

The second output moves from just above 0.7 to just below it. The two computations already differ before the first multiplication. FP32 stores 0.1 as approximately 0.10000000149. BF16 stores it as 0.10009765625.

Let <i>Q<sub>p</sub></i> round a real number to the nearest value representable in format <i>p</i>, breaking ties to even. For a tensor, apply it to each entry.

<div class="formula"><i><span class="cast">Q<sub>p</sub></span> : ℝ → 𝔽<sub>p</sub></i></div>

If only the inputs are rounded, the equation becomes

<div class="formula"><i>y = <span class="cast">Q<sub>p</sub></span>(W) <span class="cast">Q<sub>p</sub></span>(x) + <span class="cast">Q<sub>p</sub></span>(b)</i></div>

Storing the output in the same format adds one more rounding step.

<div class="formula"><i>y = <span class="cast">Q<sub>p</sub></span>(<span class="cast">Q<sub>p</sub></span>(W) <span class="cast">Q<sub>p</sub></span>(x) + <span class="cast">Q<sub>p</sub></span>(b))</i></div>

**Is specifying the precision of every tensor enough to determine the result?**

<h3 id="reduction-order">Rounding and Reduction Order</h3>

Return to the second output. The equation above treats the dot product as exact. What if we round after each addition?

<div class="formula"><i>y₂ = 4 × 0.1 + 0.2 + 0.1</i></div>

Write the three terms as <i>u = 0.2</i>, <i>v = 4 × 0.1</i>, and <i>w = 0.1</i>. To control the order ourselves, we’ll add them explicitly. Within each run, only the parentheses change.

```python
formats = (
    torch.float32, torch.bfloat16
)
for dtype in formats:
    u = x[1].to(dtype)
    v = 4 * x[0].to(dtype)
    w = b[1].to(dtype)
    left = (u + v) + w
    right = u + (v + w)
    print(left.item(), right.item())
```

| Reduction order | FP32 | BF16 |
|:---|---:|---:|
| (u + v) + w | 0.7000000476837158 | 0.703125 |
| u + (v + w) | 0.699999988079071 | 0.69921875 |

**Same inputs. Same precision. Different results.**

In BF16, the first addition rounds to 0.6015625 when we add <i>u</i> and <i>v</i>, and to 0.5 when we add <i>v</i> and <i>w</i>. The last addition takes those rounded values as inputs.

<!-- graphic: sum-order-en -->

For these inputs, addition is no longer associative <span class="paper-cite">[<a href="#ref-6" title="What Every Computer Scientist Should Know About Floating-Point Arithmetic">6</a>]</span>.

<div class="formula"><i><span class="cast">Q<sub>p</sub></span>(<span class="cast">Q<sub>p</sub></span>(u + v) + w) ≠ <span class="cast">Q<sub>p</sub></span>(u + <span class="cast">Q<sub>p</sub></span>(v + w))</i></div>

In a GPU kernel, the way threads divide a dot product determines which terms get added first. In distributed training, the order in which devices combine partial sums plays the same role. Both choices put parentheses into a sum that has none on paper.

[Defeating Nondeterminism in LLM Inference](https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/) shows how changing the batch size can change the order in which a GPU kernel adds partial sums. If the resulting rounding differences swap the two highest logits, greedy decoding picks a different token.

<h2 id="impact">When Numerical Errors Matter</h2>

So what? Does a small numerical error actually matter in training?

Start with one training example. Follow a rounding error from the model’s output to the loss, then to the gradient used for the update.

<h3 id="offset">Breaking Mathematical Invariants</h3>

**Should adding 16 to every logit change the loss?**

<div class="noted-example">
<p>Consider a toy example with a vocabulary of 50,000 tokens. After “The capital of France is”, the target <i>Paris</i> scores 0.03125 and the runner-up <i>Rome</i> scores 0. For simplicity, give each of the remaining 49,998 tokens a logit of −12.</p>
<p>Shift <em>all</em> the logits by 16. Paris and Rome now score 16.03125 and 16, and every other token scores 4. All pairwise gaps stay the same, so in exact arithmetic the loss stays the same too.</p>
<details class="margin-note" id="identity">
<summary>Why is the loss unchanged?</summary>
<p>Adding <i>c</i> to every logit multiplies both the numerator and the denominator of softmax by <i>e</i><sup>c</sup>. The factor cancels. Every token keeps its probability, including the target. This is <strong>translation invariance</strong>.</p>
<div class="formula"><i>Lᵧ</i>(<i>z</i> + <i>c</i>𝟙) = <i>Lᵧ</i>(<i>z</i>)</div>
</details>
</div>

Now suppose the model’s final linear layer, the LM head, returns BF16 logits. The next line converts them to FP32 before computing the loss.

```python
logits = lm_head(h)
loss = F.cross_entropy(logits.float(), labels)
```

BF16 stores the original logits exactly. Near 16, the next higher BF16 value is 16.125. Only one score changes during rounding. **Paris drops from 16.03125 to 16, tying Rome.**

<!-- graphic: gap-en -->

The second line converts both scores to 16 in FP32. The probability of Paris falls from 44.1% to 43.3%, so its cross-entropy rises from about 0.82 to 0.84.

For a bias-free head with weights <i>W</i> and hidden state <i>h</i>, the missing operation is the rounding of <i>Wh</i> before it reaches the loss.

<!-- graphic: equations-en -->

The derivative with respect to the Paris logit is <i>P</i>(Paris) − 1. It changes from about −0.559 to −0.567.

<h3 id="training">How Rounding Errors Evolve During Training</h3>

Adding 16 to every logit made Paris and Rome tie. **Can the logits shift together far enough during training for rounding to erase a lead?**

To see how rounding errors evolve during training, consider the following prompt.

```text
France: Paris
Italy: Rome
France: Paris
Italy: Rome
France:
```

We feed the same prompt to [eight checkpoints of Pythia-70M](rounding.html#paris-replay), from initialization to step 143,000. The model runs in FP32, and only the LM head output is rounded to BF16.

<!-- graphic: vocab-en -->

Compare the logits for the same prompt at steps 1,000 and 143,000.

<!-- graphic: offset-change-en -->

The mean logit increased by 1,058.89 between the two checkpoints. Recall that adding a constant to every logit leaves softmax probabilities unchanged in exact arithmetic.

In BF16, however, the spacing between representable values near the mean increased by **512×**.

Eventually, the spacing can grow wide enough for rounding to erase the gap between the two leading tokens.

At step 120,000, Paris led Rome by 1.14 points. BF16 values here are 4 apart. Paris rounded up to 668 and Rome down to 664, **widening the lead to 4**.

At step 143,000, Rome had moved ahead. Its score of 1078.44 and Paris’s 1077.78 both rounded to 1080. So did Italy’s 1076.23. With BF16 values now 8 apart, **three tokens tied for first.**

**How often does this happen in ordinary text?**

<div class="noted-example">
<p>At each of <a href="rounding.html#q3">eight Pythia-70M checkpoints</a>, the model predicted the next token at the same 2,048 positions in <i>Tiny Shakespeare</i>. The replay ran in FP32 and rounded only the LM head output to BF16.</p>
<details class="margin-note" id="tiny-shakespeare">
<summary>Tiny Shakespeare</summary>
<p>A collection of dialogue from Shakespeare’s plays. The replay uses 16 passages from the last 10% of the text. <a href="https://github.com/karpathy/char-rnn/tree/6f9487a6fe5b420b7ca9afb0d7c078e37c1d1b4e/data/tinyshakespeare">Source text</a></p>
</details>
</div>

At each position, compare the cross-entropy gradients with respect to the logits before and after rounding. An angle of 0° means the two gradients point in the same direction.

<figure id="fig-drift">
<div class="paper-figure">
<!-- graphic: drift-en -->
</div>
<figcaption>Both panels cover the same 2,048 positions, including ties. Each angle compares FP32 logits with their BF16-rounded values at the same checkpoint. Both gradients were evaluated in FP64. <a href="/assets/files/precision/evidence/winner-positions.csv">Per-position measurements</a></figcaption>
</figure>

At step 60,000, even the largest turn was just 1.32°. By step 143,000, the **median turn was 12.17°**. At 1,342 of the 2,048 positions (65.5%), the gradient turned more than 10°.

Rounding created a tie at 1,749 of those positions. <strong id="review-winner" class="review-question">What about the other 299, where the same token still won outright?</strong>

<h3 id="gradients">Same Prediction, Different Gradients</h3>

At [**184 of those 299 positions (61.5%)**](rounding.html#winner-check), the logit gradient turned by more than 10° even though the same token still won outright.

Consider the capital list at step 120,000. Paris remains the most likely token after rounding. Its lead over Rome even grows from 1.14 to 4. Yet the gradient rotates by **13.22°**.

**Where does this rotation come from?**

Recall the gradient of cross-entropy with respect to the logits <i>z</i> for a target token <i>y</i>.

<div class="formula"><i>g</i> = ∇<sub><i>z</i></sub> <i>L</i><sub><i>y</i></sub> = softmax(<i>z</i>) − <i>e</i><sub><i>y</i></sub></div>

Greedy decoding needs only the argmax. The gradient depends on **the entire probability distribution**. Its component for the target is <i>P</i>(Paris) − 1. For every other token, the component is simply that token’s probability.

Take two wrong answers, Rome and France. Before rounding, Rome was 4.28 times as likely as France. Both logits rounded to 664, making the two tokens equally likely. Rescaling a vector preserves the ratio of its components. Since that ratio changed, the gradient had to turn.

<strong id="review-paris" class="review-question">What happens if only the score for Paris is rounded?</strong>

<!-- graphic: gradient-en -->

Rounding only the Paris logit shortened the gradient to 38.6% of its original length without changing its direction. Rounding only the wrong tokens produced the same **13.22°** turn as rounding every logit.

**Why do the two angles match?**

Let <i>p</i> = softmax(<i>z</i>). If we exclude the correct token <i>y</i> and renormalize the remaining probabilities, we get a distribution <i>q</i> over the wrong tokens. Its entries are <i>q</i><sub><i>y</i></sub> = 0 and <i>q</i><sub><i>i</i></sub> = <i>p</i><sub><i>i</i></sub> / (1 − <i>p</i><sub><i>y</i></sub>) for <i>i</i> ≠ <i>y</i>. We can now factor the gradient into two parts.

<div class="formula">∇<sub><i>z</i></sub> <i>L</i><sub><i>y</i></sub> = (1 − <i>p</i><sub><i>y</i></sub>)(<i>q</i> − <i>e</i><sub><i>y</i></sub>)</div>

The factor 1 − <i>p</i><sub><i>y</i></sub> scales the vector. **Its direction depends entirely on how the wrong tokens divide that probability among themselves.** Changing only the Paris logit leaves the odds of Rome versus France, and every other pair of wrong tokens, unchanged.

In “Only wrong tokens,” the Paris logit stays at 666.509. Its probability still falls from 46.12% to 40.87% because the other logits change the softmax denominator. Rounding Paris as well changes the scale again, but leaves <i>q</i> unchanged. That’s why both cases give the same angle.

Checking only whether Paris won would have missed this rotation. The angle measures a change in the logit gradient. The parameter update also depends on the rest of the network and the optimizer.

<h3 id="routing">Beyond Cross-Entropy</h3>

Is there anything special about cross-entropy?

From the first embedding lookup to the final optimizer step, the model works with finite-precision values. **Rounding can change the result at any stage of training.**

<figure id="fig-pipeline">
<!-- graphic: pipeline-en -->
<figcaption>Selected sources of numerical error and their effects. Each layer receives the previous layer’s rounded output. Errors can accumulate across <i>N</i> layers without growing at every layer. <a href="rounding.html#precision-across-a-training-step">Explore the experiments&nbsp;↗</a></figcaption>
</figure>

**What if a small difference disappears?**

<div class="formula"><i><span class="cast">Q</span>(x + δ) = <span class="cast">Q</span>(x), &nbsp; δ ≠ 0</i></div>

- **Residual stream.** When a branch adds a small correction to a much larger activation, the sum can round back to the original value <span class="paper-cite">[<a href="#ref-9" title="MAI-Thinking-1: Building a Hill-Climbing Machine">9</a>]</span>.
- **Gradient accumulation.** As the gradient buffer grows in magnitude, a new contribution can [disappear from the sum](rounding.html#small-additions) <span class="paper-cite">[<a href="#ref-10" title="The Llama 3 Herd of Models">10</a>]</span>.
- **Muon.** <span class="paper-cite">[<a href="#ref-11" title="Muon: An optimizer for hidden layers in neural networks">11</a>]</span> In a [2 × 2 counterexample](rounding.html#muon-iteration), the first BF16 Newton–Schulz iteration made two distinct rows identical. The angular difference from FP32 grew from **0.55° to 50.41°** over five iterations.

**What if a small error changes a decision?**

Suppose a router picks eight experts for each token <span class="paper-cite">[<a href="#ref-12" title="OLMoE: Open Mixture-of-Experts Language Models">12</a>]</span>. If the eighth and ninth scores are nearly tied, even a tiny error can reverse their order. That error can originate several operations before the router.

- **RoPE.** <span class="paper-cite">[<a href="#ref-13" title="When Precision Meets Position: BFloat16 Breaks Down RoPE in Long-Context Training">13</a>]</span> Shifting every position ID by 2,048 preserved all relative distances. Even with FP32 rotations, [one of the eight experts changed for a comma](rounding.html#q9).
- **RMSNorm.** <span class="paper-cite">[<a href="#ref-14" title="gpt-oss reference implementation">14</a>]</span> Moving a single BF16 cast from before the learned gain to after it [changed the selected experts at 249 of 30,720 positions](rounding.html#q8).
- **MoE routing.** Rounding the router scores to BF16 [tied eighth and ninth place at 198 positions](rounding.html#q10). The selected experts changed at 97 of them. [Rollout Routing Replay](https://arxiv.org/abs/2510.11370) records the experts chosen during rollout and reuses those choices during training <span class="paper-cite">[<a href="#ref-15" title="Stabilizing MoE Reinforcement Learning by Aligning Training and Inference Routers">15</a>]</span>.

**What if the same model produces different results?**

- **FlashAttention.** Changing the tile size can change [the order of additions](#reduction-order) when combining partial results <span class="paper-cite">[<a href="#ref-16" title="FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness">16</a>, <a href="#ref-17" title="Is Flash Attention Stable?">17</a>, <a href="#ref-18" title="Why Low-Precision Transformer Training Fails: An Analysis on Flash Attention">18</a>]</span>.
- **Parallelism.** How GPUs divide the work can change the order in which they sum gradients, partial matrix products, or weighted expert outputs <span class="paper-cite">[<a href="#ref-19" title="DeepSeek-V4: Towards Highly Efficient Million-Token Context Intelligence">19</a>, <a href="#ref-20" title="RL infrastructure at Microsoft AI">20</a>]</span>.
- **Training–inference mismatch.** Even with identical weights and BF16 tensors, two engines can round at different points. In [RL experiments on four Qwen models](https://arxiv.org/pdf/2610.32951#page=7), aligning the rounding points in the RoPE path alone prevented the training collapse seen in the baseline <span class="paper-cite">[<a href="#ref-21" title="Where Rounding Happens Matters: Rounding-Location Alignment Stabilizes LLM Reinforcement Learning">21</a>]</span>.

These issues have motivated specialized kernels, higher-precision operations, and changes to training algorithms.

Despite their apparent differences, these failures share a common underlying issue. **The mathematical formulation does not capture how the computation is actually performed.**

<h2 id="open-questions">Open Questions Beyond Precision</h2>

Finite precision is just one example of what gets left out.

Modern ML systems are built around limited memory capacity, memory bandwidth, computational throughput, and communication bandwidth. To work within these constraints, we introduce approximations, partition computations across devices, and sometimes allow different components of a system to operate asynchronously.

Many of these decisions are made at the implementation level, long after the mathematical model has been designed.

**How much of the behavior we observe during training comes from the model we designed, and how much comes from the system we built to train it?**

There are several open questions worth exploring.

- **How much error is acceptable?** Is a gradient rotation of 1° acceptable? What about 10°? How do we distinguish harmless numerical noise from errors that fundamentally alter training dynamics? Should the threshold change throughout training?

- **Can we systematically identify sources of error?** Many of the issues discussed in this post were discovered after years of widespread use. Can we formally specify the properties an implementation must preserve, derive conditions under which they hold, and monitor those conditions during training?

- **Can we make mathematical model design more system-aware?** What if numerical precision, rounding behavior, and hardware constraints were considered from the beginning? Could we design architectures, normalization schemes, and optimizers that are inherently more robust to these constraints?

We spend enormous amounts of compute optimizing the models we design. Yet there is a more fundamental question worth asking.

**Are we actually training the model described by our equations?**

*Part II will explore two possible approaches to narrowing this gap — Formal Verification and System-Aware Mathematical Design.*

<h2 id="references">References</h2>

<!-- graphic: references -->

<!-- graphic: citation -->

<h2 id="appendix">Appendix</h2>

[Experiment record · Measurements and reproduction steps](rounding.html)
