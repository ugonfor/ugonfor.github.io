---
layout: experiment
title: "Do we have to edit the ten digits?"
date: 2026-12-29
categories: [tech]
listed: true
author: human
reproduction: true
takeaway: "For a 349-byte CNN, representatives gave 78.64%, searching real images gave 82.29%, and editing gave 83.92%. Searching real handwriting recovered about 69% of the original gain."
---

## Setup

When the training file is limited to 345 bytes, how far can careful selection take us? Editing ten examples nearest their class means previously gained 5.28 pp on MNIST with a 349-byte CNN. About 84% of the net increase in correct predictions came from 8 and 9. The original ten might have been a weak baseline, so we gave real images the same number of search opportunities.

Every condition used one binary 12×12 image per digit and the same learning procedure. The new comparison proposed actual handwriting in place of pixel flips. This exploratory follow-up was motivated by the earlier test results. The [run records and reproduction files](#files) are available below.

<details>
<summary>Controls and limitations</summary>

- Start from the examples nearest the class means among 60,000 training images. At each round apply 64 common transformations to the incumbent and 6 candidates. Compare them against the same 128 real images of the digit, using pixels and differences in four directions. Prefer the incumbent on ties.
- Repeat 100 times. Real search draws 600 distinct original examples per digit at random, excluding the starting image. Editing flips a pixel once or twice, possibly at different positions. The number of scores, transformations and comparison targets match. The proposal geometry and elapsed time can differ.
- Seeds 7001 through 7032 shared starting weights, minibatch order and training transformations within each pair. Each model took 1,000 updates with batches of 64 and rounded weights on the last 800. The layers have 4 and 8 channels. The file uses 2 or 4 bits per weight and 88 bytes for scales and biases. The reader is separate.
- Every starting file and final edited file matched the earlier experiment byte for byte. We reused 128 prediction vectors from those two conditions and trained 64 fresh networks on searched real images. Independent inference from the saved models agreed on all 640,000 new predictions. The time below covers this follow-up.
- All runs used the same 10,000 test images. The 95% intervals use paired t statistics over 32 seeds. The main contrast is editing minus real search at 349 bytes. Other comparisons are descriptive. An Apple M4 CPU ran Python 3.12.12, NumPy 2.2.6, SciPy 1.15.3 and PyTorch 2.9.1.

</details>

## Experiments

### [Answered] How much do edits add after searching real images?

At 349 bytes, ten edited digits gave 83.92% and ten real search winners gave 82.29%. Editing led in 18 of 32 pairs. The mean difference of +1.63 pp had a 95% interval from −0.16 to +3.41 pp. The ranking is uncertain in this setting.

<figure id="fig-1">
<!-- chart -->
<figcaption>At 349 bytes, the nearest representatives scored 78.64%. Searching real images gained +3.65 pp. At 610 bytes, real search scored 84.88% and editing scored 88.18%.</figcaption>
</figure>

<!-- graphic: compare-en -->

At seed 7007 the 349-byte model scored 79.35% with real search and 70.87% with edits. At seed 7029 the order reversed with 73.54% and 87.23%. For the digit 8, editing gained an average of 294.91 correct answers over the starting file. Searching real examples already gained 266.62.

At 610 bytes, edits led in 30 of 32 pairs. The mean gain was +3.29 pp with a 95% interval from +2.44 to +4.15 pp. The difference between the gains at the two precisions was +1.67 pp with a 95% interval from −0.08 to +3.41 pp. This leaves the effect of precision on the gain uncertain.

This comparison addresses storing a training file to teach a new model. Deploying one trained classifier requires a separate comparison of inference files.

## Related work

The representative and edited conditions reuse the [32 paired restarts](/experiments/mnist-repeat/). The new condition searches real handwriting, so only that search and the resulting fits add to the earlier computation.

- [Dataset Distillation](https://arxiv.org/abs/1811.10959) used ten synthetic MNIST examples with fixed initialization.
- [Dataset Distillation as Data Compression](https://arxiv.org/abs/2507.17221) accounts for sample, label and decoder storage.
- [Do Distilled Sets Outperform Coresets?](https://arxiv.org/abs/2606.18209) compared selection and synthesis at scale. This experiment focuses on tiny models with binary inputs.

## Acknowledgements

The [MNIST](https://keras.io/api/datasets/mnist/) data are from Yann LeCun, Corinna Cortes and Christopher J. C. Burges. Modified digits are shared under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
