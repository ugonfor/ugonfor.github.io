---
layout: experiment
title: "What changes when one training eight is replaced?"
date: 2026-12-29
categories: [tech]
listed: true
reproduction: true
author: human
takeaway: "Replacing the eight gained 3.44 percentage points with nine representatives and 2.71 points with nine distilled images. The effect depended on the digit and on which other images trained the classifier."
---

## Setup

In the 345-byte MNIST experiment, recall rose most for 8 and fell most for 4. How much of the change on test eights came from the training eight itself? This **exploratory comparison** was chosen after inspecting the main test results.

Each file contained one image for every digit from 0 through 9. The 10 possible substitutions, 2 directions and 5 seeds required 100 fresh CNN fits. Paired runs shared label order, starting weights, minibatches, transformations and 1,000 updates. All used the same 10,000 test images.

<details>
<summary>Data and checks</summary>

The setup matched the main experiment with Python 3.12.12, PyTorch 2.9.1 and an Apple M4 CPU. The seeds were 1103, 2207, 3301, 4409 and 5519. Each comparison measures the difference in overall accuracy (pp) between runs at the same seed. The curves highlight 8 and 4. The panel below shows every digit. In the main reproduction archive, `verify_swaps.py` under `swaps/mnist-one-edit` checks the single-image replacements and recounts all 700 prediction vectors.

</details>

## Experiments

### [Answered] How much does replacing the eight alone help?

Replacing only the 8 in a set of ten representatives raised mean accuracy from 85.64% to 89.08%. Of the 343.8 additional correct answers on average, test eights accounted for a net gain of 340.0.

<figure id="fig-1">
<!-- chart -->
<figcaption>Subtract accuracy with ten representatives from accuracy with a single substitution. For 8 the final difference ranged from +2.74 to +4.82 pp across seeds.</figcaption>
</figure>

For 3 the same edit gained 71.8 correct answers overall, only 0.4 of them on test threes. Editing a training digit also changes predictions for other labels.

### [Answered] What if the other nine images are already distilled?

Restoring the representative 8 lowered mean accuracy from 91.24% to 88.53%. All five pairs favored the distilled eight.

<figure id="fig-2">
<!-- chart -->
<figcaption>To keep the sign consistent, subtract the score after restoring one representative from the fully distilled score. The difference for 8 ranged from +1.97 to +3.38 pp.</figcaption>
</figure>

<!-- graphic: single-en -->

Editing 4 gained +0.10 pp in overall accuracy among representatives and +0.45 pp among distilled images. The sum of the individual changes differs from the effect of editing all ten at once.

## Related work

This question arose from [the original comparison by digit](/experiments/mnist-training-bytes/). The [shared archive](#files) includes all 100 substitutions and the five original pairs of files.

[Dataset Distillation](https://arxiv.org/abs/1811.10959) evaluates models trained on small synthetic sets. Here a single image changes between two runs that start with identical weights.

## Acknowledgements

The [MNIST](https://keras.io/api/datasets/mnist/) data are from Yann LeCun, Corinna Cortes and Christopher J. C. Burges. Original examples and adapted digits in the shared archive are available under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
