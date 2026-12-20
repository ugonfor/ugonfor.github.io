---
layout: essay
title: "The Illusion of Precision"
subtitle: "A Fundamental Cause of Failures in ML Systems and How to Detect Them"
date: 2026-12-19
categories: [tech]
tags: [LLM training, BF16, Floating point, Formal verification]
listed: true
author: agent
---

<pre class="opening"><code>logits = lm_head(h)
loss = F.cross_entropy(logits<span class="wide">.float()</span>, labels)</code></pre>

Is FP32 cross-entropy enough to preserve the differences between logits?

With just two possible next tokens, a lead of 1/32 for the correct one gives a loss of 0.677644. Change the input so the head adds 16 to both logits and the loss can jump to **0.693147**.

That’s ln 2 to six decimal places, the loss for a fifty-fifty prediction. Where did the lead go?

<h2 id="offset">What the equation leaves out</h2>

In exact arithmetic, (0.03125, 0) and (16.03125, 16) give the same probabilities. The factor of <i>e</i>¹⁶ cancels in the softmax.

Adding any constant <i>c</i> to every logit in <i>z</i> leaves cross-entropy <i>Lᵧ</i> for target <i>y</i> unchanged. This is *translation invariance*.

<div class="formula" id="identity"><i>Lᵧ</i>(<i>z</i> + <i>c</i>𝟙) = <i>Lᵧ</i>(<i>z</i>)</div>

The standard softmax implementation exploits this property. Subtracting the maximum logit brings the largest exponential down to 1, preventing overflow while preserving the probabilities.

But **when** does the subtraction happen?

<figure id="fig-round">
<div class="paper-figure">
<div class="fig-heading"><span>Figure 1</span><b>In BF16, 16 and 16.03125 round to the same value.</b></div>
<!-- graphic: round-en -->
</div>
<figcaption>Switch the head output to FP32 and the gap survives at 16. At 2²⁰ even FP32 loses it. <a href="rounding.html#q1">Reproduce the two lines</a></figcaption>
</figure>

In BF16 the next number above 16 is 16.125, so 16.03125 rounds to 16. If the head returns BF16, <code>.float()</code> faithfully converts both copies of 16 to FP32.

<p id="remedy">Subtracting the maximum <strong>before storage</strong> gives (0, −1/32). Subtracting it <strong>after storage</strong> gives (0, 0). Both paths use FP32 cross-entropy with <a href="https://docs.pytorch.org/docs/stable/amp.html">AMP</a> disabled.</p>

Writing the product of the head weights <i>W</i> and hidden state <i>h</i> as <i>Wh</i> leaves out when and how it gets rounded. A single <span class="cast">Q</span> makes that step explicit.

<!-- graphic: equations-en -->

[A Fix for Softmax and Cross-Entropy](https://arxiv.org/abs/2610.31642) shows how rounding the target probability to 1 inside the loss can erase the target derivative. Here the [gradient is (−0.5, 0.5)](rounding.html#gradient-sum), exactly right for a tie. Even a perfect loss implementation can’t recover the missing lead.

<h2 id="intervention">Why rounding can matter more later in training</h2>

How large do logits get in practice? [Salishev and colleagues](https://arxiv.org/pdf/2610.28958v1#page=35) report a median logit of 1,061 in Pythia-70M. The median lead over the runner-up was 0.73. Around 1,061, BF16 values are 8 apart.

A replay of [eight checkpoints](rounding.html#q3) follows the same 2,048 positions in *Tiny Shakespeare*. [Pythia’s original training run](https://github.com/EleutherAI/pythia) used FP16 mixed precision. The replay runs each checkpoint in FP32 and rounds only the head output to BF16.

At steps 60,000 and 90,000 the median lead was about 0.75. The median winning logit rose from 19.5 to 151.3. BF16 spacing near it widened **from 1/8 to 1**. New ties for first place rose from 105 to 717.

Why not recompute just the ties in FP32? At step 90,000, [restoring those 717 rows](rounding.html#tie-recheck) recovers **the FP32 winner at all 2,048 positions**.

Does that also recover the training signal?

<p id="positions">After “That beasts shall trem” in <a href="https://www.folger.edu/explore/shakespeares-works/the-tempest/read/1/2/"><em>The Tempest</em></a>, the correct next token is <code>ble</code>. It won outright before and after storage at both checkpoints. A tie check skips this position.</p>

The angle between two vectors captures what the tie check misses. These are the gradients of FP64 cross-entropy with respect to the original and the rounded logits at this position. At step 60,000 they were 0.301° apart. At step 90,000 they were **2.488°** apart.

The explanation lies in the wrong answers. Each wrong token’s gradient component <i>g</i> equals its probability. In the ratio of two components the softmax denominator cancels.

<div class="formula"><i>g</i><sub>est</sub> / <i>g</i><sub>el</sub> = exp(<i>z</i><sub>est</sub> − <i>z</i><sub>el</sub>)</div>

At step 90,000 the derivative for <code>est</code> was 1.60 times that for <code>el</code>. After storage they were equal. If only the length of the vector had changed, that ratio would have stayed the same.

<figure id="fig-pairs">
<div class="paper-figure" id="angles">
<div class="fig-heading"><span>Figure 2</span><b>The winner stayed put. Ranks 4–8 all rounded to 138.</b></div>
<!-- graphic: rivals-en -->
</div>
<figcaption>Bars measure derivatives relative to <code>el</code> in each column. These five tokens formed a tie. <a href="rounding.html#ble-probe">Rounding selected logits</a></figcaption>
</figure>

<p id="direction">Rounding only <code>ble</code> made the gradient 51% longer without changing its direction. Every wrong answer’s probability scales by the same factor, and the target derivative is their negative sum. Rounding only the wrong answers reproduced the full 2.488° turn.</p>

At 1,046 positions the same token won outright at both precisions and both checkpoints. The turn grew at <a id="fig-turns" href="rounding.html#fig-turns">1,045 of them</a>.

The effect persists with fixed weights. At step 60,000, [adding 1,024 to every logit before storage](rounding.html#q4) changed the gradient of **all model parameters**. Across 16 passages, the median angle from the original FP32 parameter gradient grew from 0.46° to 26.81°.

<h2 id="inside">A comma took a different route</h2>

Returning FP32 logits eliminates the BF16 cast at the head. How well do invariances hold in FP32 elsewhere in the model?

Cross-entropy depends on relative scores. With [RoPE](https://arxiv.org/abs/2104.09864), the positional contribution to a query–key dot product depends on relative position. Adding the same offset to every position rotates both vectors together, preserving the dot product.

Two runs of the first [OLMoE](https://huggingface.co/allenai/OLMoE-1B-7B-0924) block share 128 tokens, a mask and pre-rotation queries and keys. Both use FP32 from rotation through routing. One starts counting at 0, the other at 2,048.

The router selects eight of 64 experts. For the comma in “Come<strong class="cast">,</strong>” seven slots stayed fixed. Experts 1 and 17 competed for the last one.

<figure id="fig-comma">
<div class="paper-figure">
<div class="fig-heading"><span>Figure 3</span><b>When the gap crossed zero, expert 17 took the eighth slot from expert 1.</b></div>
<!-- graphic: comma-en -->
</div>
<figcaption>With FP32 inputs, the set changed at <a href="rounding.html#q9">two of 30,720 positions</a>. In FP64, expert 1 kept the lead at both starting points for this comma.</figcaption>
</figure>

<p id="query">If each score can move by at most <i>ε</i>, eighth place could fall by <i>ε</i> and ninth rise by <i>ε</i>. A gap <strong>above 2<i>ε</i></strong> preserves the set. The error bound depends on <a id="fig-cutoff" href="rounding.html#route-pair">where rounding occurs</a>.</p>

<h2 id="verification">How accurate is accurate enough?</h2>

The top two experts can swap places and both still get the token. In cross-entropy, even the gap between fourth and eighth place affects the gradient. Would preserving every rank preserve its direction?

Formal verification starts by specifying what must hold across the entire input domain. [Anthropic’s Rattle ray tracer](https://github.com/anthropics/rattle/blob/main/rattle/examples/ray_tracer/README.md) sets a tolerance on where a ray hits an object.

The softmax example in [Lean Verified Precision](https://srush.github.io/LeanSoftmax/) shows why this choice matters. Approximating a probability near 1 by 1 barely changes it. Subtract 1 to compute the target derivative and the signal vanishes.

Rank and direction can also come apart. In [a counterexample found by Z3](rounding.html#q2), two distinct logits round to a tie. Yet with two tokens and the first as target, even a tie leaves the gradient pointing along (−1, 1).

With three tokens, all the ranks can survive while the gradient turns. Wrong answer B sits halfway between two BF16 values and A sits one FP32 step higher.

<figure id="fig-witness">
<div class="paper-figure">
<div class="fig-heading"><span>Figure 4</span><b>Every rank survives. The gradient still turns by more than 2.06°.</b></div>
<!-- graphic: witness-en -->
</div>
<figcaption>16.0625 is halfway between 16 and 16.125. Rounding ties to even sends B down and A up. <a href="rounding.html#q5">The counterexample in Lean</a></figcaption>
</figure>

The gap between A and B widens from 2⁻¹⁹ to 1/8. As with <code>est</code> and <code>el</code>, that gap determines the ratio of their derivatives.

A bound on the change in these gaps gives a bound on the angle. [The proof in Lean](rounding.html#q5) holds for any vocabulary size. **If rounding changes every gap between wrong answers by at most 1/8, the gradient turns by at most 2.07°.** Three tokens nearly reach that limit.

The bound covers one position’s logit gradient with a single target, before further rounding during backpropagation. How much rotation affects training quality remains open.

<h2 id="coverage">The proof stays the same. The model changes.</h2>

If every FP32 logit at a position lies in [−32, 32], one BF16 cast moves each by at most 1/16. Even opposite errors change a gap by at most 1/8. This range check certifies the 2.07° bound without comparing every pair.

At step 60,000 every logit at the position of <code>ble</code> was in range. At step 90,000, <code>ble</code> alone scored 146.419. The turn reached 2.488°. Did every position outside the range exceed 2.07°?

<figure id="fig-time">
<div class="paper-figure">
<div class="fig-heading"><span>Figure 5</span><b>Coverage fell from 100% to 0% on the same 2,048 positions.</b></div>
<!-- graphic: timeline-en -->
</div>
<figcaption>Counts include ties and changes of winner. Select 60k and 90k to follow <code>ble</code> alongside the full sample. <a href="rounding.html#range-replay">All eight checkpoints</a></figcaption>
</figure>

At step 90,000 all 2,048 positions fell outside the range. **1,282 positions (62.6%)** actually exceeded 2.07°. Recomputing every position outside the range would also revisit 766 positions already within tolerance.

Recomputing just the 717 ties has the opposite problem. Every winner now matches FP32, yet the gradient still turns by more than 2.07° at [852 positions](rounding.html#tie-recheck). One of them is <code>ble</code>.

Two rates are worth tracking alongside the loss. What fraction of positions meet the proof’s premise? On a random sample from the same step, how often does a higher-precision replay show a turn beyond the tolerance?

<pre class="opening"><code>logits = <span class="cast">lm_head(h)</span>
loss = F.cross_entropy(logits.float(), labels)</code></pre>

The <code>.float()</code> on the second line sets the dtype that reaches cross-entropy. The first line can already change the gaps between wrong answers that determine the gradient’s direction.

**Which differences have to survive the first line?**

<p class="companion"><a href="rounding.html#questions">Explore all 11 experiments →</a> <a href="rounding.html#head-normalization">Weight normalization at the LM head</a> <a href="rounding.html#q7">Training–inference mismatch in RL</a> <a href="rounding.html#q11">Lost AdamW updates</a></p>

<!-- graphic: notes-en -->
