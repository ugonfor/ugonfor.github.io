---
layout: essay
title: "Paris still wins. Why does the gradient turn?"
subtitle: "What BF16 rounding changes in the odds between two wrong answers"
date: 2026-12-25
categories: [tech]
listed: false
author: agent
---

**Table of Contents**

1. [TL;DR](#tldr)
2. [Is the winning token enough?](#motivation)
3. [Paris and two alternatives](#example)
   1. [The lead grew](#operation)
   2. [What if only Paris is rounded?](#control)
4. [The positions a tie check missed](#frequency)
5. [Would the weight update turn too?](#open-questions)

<h2 id="tldr">TL;DR</h2>

- When a language model completed a list of capitals, Paris was the sole winner before and after BF16 rounding. The logit gradient turned by **13.22°**.
- Rounding just Paris preserved the direction. Rounding just the wrong answers reproduced the entire turn.
- A tie check also missed changes on other inputs. These measurements leave open how much the weight update would change.

<h2 id="motivation">Is the winning token enough?</h2>

Can the last layer of a language model store its output scores in BF16? For a decoder that picks the highest score, checking that the same token wins outright before and after storage settles the prediction at that position.

Training also uses the scores to compute cross-entropy. **If the next token stays the same, does the direction of steepest descent stay the same too?**

<h2 id="example">Paris and two alternatives</h2>

<h3 id="operation">The lead grew</h3>

Here is the capital list from [The Illusion of Precision](https://ugonfor.kr/tech/2026/12/19/illusion-of-precision.html#training). The input to the step 120,000 checkpoint of Pythia-70M ends at the last colon.

```text
France: Paris
Italy: Rome
France: Paris
Italy: Rome
France:
```

The target is ` Paris`, including the leading space. The model assigns each candidate a score called a logit. These are the top three of the 50,304 logits in FP32.

| Token | FP32 | BF16 |
|:---|---:|---:|
| Paris | 666.509 | 668 |
| Rome | 665.373 | 664 |
| France | 663.920 | 664 |

The lead over Rome grew from 1.14 to 4. Below Paris, Rome and France tied. The angle between [the gradients computed from the original and stored logits](https://ugonfor.kr/experiments/rounding/#paris-replay) was 13.22°.

Did the gradient turn because the score for Paris rose, or because the gap between the wrong answers disappeared?

<h3 id="control">What if only Paris is rounded?</h3>

Start with two copies of the same [FP32 output](https://ugonfor.kr/assets/files/precision/evidence/paris-120000.f32). Round only the Paris logit in one copy. Leave only Paris untouched in the other.

```python
import torch

z = torch.from_file(
    "paris-120000.f32",
    size=50304, dtype=torch.float32,
)
y = 7785
bf = z.bfloat16().float()

only_paris = z.clone()
only_paris[y] = bf[y]

only_others = bf.clone()
only_others[y] = z[y]
```

<figure id="fig-control">
<picture><source media="(max-width:759px)" srcset="https://ugonfor.kr/experiments/template/lab-paris.en.small.svg" width="360" height="798"><img src="https://ugonfor.kr/experiments/template/lab-paris.en.svg" width="900" height="504" alt="Rounding only the target gives a 0.00° turn. Rounding the other logits or all logits gives 13.22°."></picture>
<figcaption>At step 120,000, the arrows show descent directions from the same origin. The original length is 1. Rounding Paris alone shortens the gradient to 38.6% of that length and preserves its direction. Rounding only the other logits gives the same 13.22° turn as rounding them all. <a href="https://ugonfor.kr/tech/2026/12/19/illusion-of-precision.html#fig-gradient">Change the rounding condition in the original figure</a></figcaption>
</figure>

Let <i>z</i> be the logits, <i>y</i> the target and <i>p</i> the token probabilities. Differentiating cross-entropy with respect to the logits subtracts 1 from just the target component.

<div class="formula"><i>p</i> = softmax(<i>z</i>)<br><i>g</i> = <i>p</i> − <i>e</i><sub>y</sub></div>

The vector <i>e</i><sub>y</sub> has a 1 at the target and 0 everywhere else. For Rome and France, both wrong answers, the ratio of the gradient components is the ratio of their probabilities. Rome was 4.28 times as likely as France. Once both scores round to 664, the ratio is 1. A change in length alone could never change that ratio.

But changing the score for Paris also changes every probability. Why does that preserve the direction?

The wrong answers share a total probability of 1 − <i>p</i><sub>y</sub>. Let <i>q</i> give each wrong answer's share of that total, with 0 at the target.

<div class="formula"><i>g</i> = (1 − <i>p</i><sub>y</sub>)(<i>q</i> − <i>e</i><sub>y</sub>)</div>

Changing only the Paris logit changes the amount left for the wrong answers to share. Every ratio among them stays fixed, so <i>q</i> stays fixed too. The same holds if Paris is rounded after the other logits. **That is why the last two arrows have different lengths and the same angle.**

<details>
<summary>Reproduce the angles and lengths in FP64</summary>

Save the <a href="https://ugonfor.kr/assets/files/precision/evidence/paris-120000.f32" download>logit file</a> and <a href="https://ugonfor.kr/experiments/template/paris-check.py" download>verification script</a> in one directory. With PyTorch installed, run `python paris-check.py` from that directory. The script combines the two code blocks on this page. The lines give the angle and relative length for Paris alone, the other logits alone and all logits, in that order.

```python
import math

def gradient(scores):
    g = scores.double().softmax(0)
    g[y] -= 1
    return g

g0 = gradient(z)
u = g0 / g0.norm()

cases = only_paris, only_others, bf
for scores in cases:
    g = gradient(scores)
    v = g / g.norm()
    angle = 2 * math.atan2(
        (u - v).norm().item(),
        (u + v).norm().item(),
    )
    ratio = g.norm() / g0.norm()
    deg = math.degrees(angle)
    print(f"{deg:.2f}° {ratio:.3f}×")
```

</details>

<h2 id="frequency">The positions a tie check missed</h2>

The capital list was chosen to illustrate the effect. To measure frequency, consider 2,048 next-token positions in 16 passages of Tiny Shakespeare. This replay uses the checkpoint at step 143,000.

The gradient turned by more than 10° at [1,342 of the 2,048 positions (65.5%)](https://ugonfor.kr/tech/2026/12/19/illusion-of-precision.html#fig-drift). That includes positions with new ties at the top. What happens at the positions a tie check would pass?

<figure id="fig-population">
<picture><source media="(max-width:759px)" srcset="https://ugonfor.kr/experiments/template/lab-cohort.en.small.svg" width="360" height="802"><img src="https://ugonfor.kr/experiments/template/lab-cohort.en.svg" width="900" height="483" alt="Excluding 1,749 new ties leaves 299 positions. At 184 of them the angle exceeded 10°."></picture>
<figcaption>At step 143,000, the angle exceeded 10° at <a href="https://ugonfor.kr/experiments/rounding/#winner-check">184 of the 299 positions (61.5%)</a> that kept the same sole winner. Both gradients were evaluated in FP64.</figcaption>
</figure>

<h2 id="open-questions">Would the weight update turn too?</h2>

When comparing training implementations, it is worth checking the logit gradient even where the winner stays the same. The 10° cutoff is a choice about what to count. These measurements cannot tell us how much rotation is harmless in training.

The measurement stops at the logits. The weight update also depends on derivatives through the preceding layers and the state of the optimizer. With the batch and optimizer state fixed, what angle would separate the two weight updates if only the storage format of the logits changed?

<h2 id="references">References</h2>

- Hyogon Ryu, [The Illusion of Precision](https://ugonfor.kr/tech/2026/12/19/illusion-of-precision.html#gradients). Source of the capital-list example and gradient decomposition.

<h2 id="appendix">Appendix</h2>

[Capital-list replay code](https://ugonfor.kr/assets/files/precision/evidence/paris_replay.py) · [Three rounding conditions](https://ugonfor.kr/assets/files/precision/evidence/paris-replay.json) · [Position-level data](https://ugonfor.kr/assets/files/precision/evidence/winner-positions.csv)
