---
layout: experiment
title: "Do 100 distilled images beat the full set in a 349-byte CNN?"
date: 2026-12-29
categories: [tech]
listed: true
reproduction: true
author: human
takeaway: "Across 32 new seeds, 100 distilled images averaged 89.28% and all 60,000 averaged 89.67%. The ranking remained uncertain. With ten images, distillation beat equal-size representatives by 5.28 pp on average."
---

## Setup

In the first five compression runs a 349-byte CNN scored 89.88% with 100 distilled images and 88.32% with all 60,000 originals. The mean difference of +1.56 pp had a 95% interval from −2.41 to +5.53 pp. Would the ordering hold if we started over?

Each of 32 new seeds produced fresh training files and new CNNs. These means exclude the first five runs. The [run record](#files) and the `repeat` folder in the primary reproduction archive provide the settings, models and predictions by seed.

<details>
<summary>Unit of comparison and decision rule</summary>

- The primary comparison subtracts accuracy with all 60,000 originals from accuracy with 100 distilled digits at 349 bytes. Before the repeat we chose to leave the ranking open if the paired 95% t interval included zero. Other contrasts are exploratory.
- The seeds range from 7001 through 7032. Starting weights and handwriting transformations match within each seed. Representative and distilled files also share the image order and batches. Every model had 1,000 updates with 64 examples each, including the full-data condition. Rounding the weights on the forward pass began after 200 updates.
- The two convolutions have 4 and 8 channels. Each model uses 2 or 4 bits per weight for 1,044 weights, plus 88 bytes for scales and biases with normalization folded in. Each saved model was read back and tested on all 10,000 MNIST test images. The network definition and runtime are external to the file.
- The test images are the same as before. Intervals describe variation across seeds. They omit uncertainty from sampling new handwriting.
- An Apple M4 CPU ran Python 3.12.12, NumPy 2.2.6, SciPy 1.15.3 and PyTorch 2.9.1. We made 320 fits from 32 seeds, 5 datasets and 2 sizes. An independent implementation agreed on all 3,200,000 predictions.

</details>

## Experiments

### [Answered] Do 100 distilled images still lead?

At 349 bytes, 100 distilled images averaged 89.28% and all 60,000 originals averaged 89.67%. The mean difference was −0.40 pp with a 95% interval from −1.75 to +0.95 pp. The distilled set won 17 pairs and the full set won 15. Neither has a clear lead.

<figure id="fig-1">
<!-- chart -->
<figcaption>At 349 bytes, 100 unedited representatives scored 89.26%. Editing gained +0.02 pp with a 95% interval from −1.03 to +1.07 pp. At 610 bytes, 100 distilled images scored 92.99% and all originals scored 93.50%.</figcaption>
</figure>

<!-- graphic: pairs-en -->

At seed 7010 the distilled set trailed the full set by 8.81 pp. At seed 7027 it led by 9.25 pp. At 610 bytes the gaps ranged from −1.96 to +1.75 pp, with a mean of −0.52 pp and a 95% interval from −0.88 to −0.15 pp.

### [Answered] What about one sample per digit?

The 349-byte model scored 83.92% with ten edited digits and 78.64% with the same ten before editing. Distillation won 29 of 32 pairs. The mean difference was +5.28 pp with a 95% interval from +3.35 to +7.21 pp.

<figure id="fig-2">
<!-- chart -->
<figcaption>Both training files used 345 bytes. At 610 bytes the edited digits scored 88.18% and the representatives scored 81.63%. The edited set led in all 32 pairs.</figcaption>
</figure>

At seed 7014 the 349-byte model fell from 80.91% before editing to 70.06% after editing. At seed 7031 it rose from 70.02% to 86.13%. The average gain from editing ten images leaves room for individual losses.

## Related work

This repeats the [first five compression runs](/experiments/mnist-packed-cnn/) using the [same training procedure](/experiments/mnist-training-bytes/). The [shared archive](#files) separates the original runs from the 32 new ones.

This combines the small synthetic datasets studied in [Dataset Distillation](https://www.tongzhouwang.info/dataset_distillation/) with [low-precision training](https://arxiv.org/abs/1609.07061). We counted the input file and the model parameters for inference separately.

## Acknowledgements

The [MNIST](https://keras.io/api/datasets/mnist/) data are from Yann LeCun, Corinna Cortes and Christopher J. C. Burges. Original examples and adapted digits in the shared archive are available under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
