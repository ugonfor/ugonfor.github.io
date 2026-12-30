---
layout: experiment
title: "How many bits does it take to teach MNIST?"
date: 2026-12-30
categories: [tech]
listed: true
author: human
reproduction: true
takeaway: "With a shared learner and decoder, 39 bytes cleared 90% on average. The smallest file to clear 90% on all 12 restarts used 42 bytes. Turning off augmentation dropped the 39-byte set from 90.37% to 65.99%."
---

## Setup

Ten images can teach a model to recognize [MNIST](https://keras.io/api/datasets/mnist/) digits, one example per digit. How much space do the examples need as pixels or as strokes? Given a shared learner and decoder, the goal is to find a small file that reaches 90% mean test accuracy across freshly initialized CNNs. The 90% threshold comes from the preceding experiment.

The first two sets store a real example nearest each class mean and an edited version at matching sizes. A third approach fits line segments to the edits, then chooses the number and positions of vertices using validation accuracy and per-class scores from newly trained students. The [code and raw predictions](#files) are available for download.

<details>
<summary>Data split and training conditions</summary>

- NumPy seed 20261229 shuffled the 60,000 training examples. The first 55,000 supplied the templates. The other 5,000 scored candidate strokes. The full-data reference drew from all 60,000. Evaluation on the 10,000 official test images followed the file and protocol freeze. Earlier experiments also used this benchmark test set.
- The central 24 × 24 patch was averaged over 2 × 2 blocks to produce a 12 × 12 grid. Each class representative was binarized at 0.35. Each round compared the current image with 6 pixel edits by matching 64 transformed views against 128 handwritten examples of that digit using ink and four directional differences. The edited masks came from a pixelwise majority vote over 100 rounds run separately with seeds 77, 78 and 79.
- Each digit started with 8 vertices. Validation scores guided selection. As the total vertex budget shrank, the search allocated vertices across digits. The smallest finalist with at least 90% mean accuracy on validation seeds 226 and 227 took 39 bytes. It became the primary comparison. Stroke fitting uses additional search and validation data, so the difference from pixels includes the change in search procedure.
- Each file stayed fixed across seeds 8201 through 8212. The two convolutional layers used 12 and 24 channels, batch normalization, ReLU and max pooling. Each of 1,000 AdamW updates used 64 draws with replacement. A cosine schedule lowered the learning rate from 0.004 to 0.00015. Corresponding runs shared initial weights and random streams.
- A total of 4 processes ran on an Apple M4 CPU with Python 3.12.12, NumPy 2.2.6, SciPy 1.15.3 and PyTorch 2.9.1. The elapsed time below covers the 228 fits in 19 conditions shared by both figures. Search and separate checks are outside that time.

</details>

## Experiments

### [Answered] Which ten-example file reached 90% on average in the fewest bytes?

The smallest file tested to average at least 90% used 39 bytes, or 312 bits. It averaged 90.37% and passed on 9 of 12 restarts. The smallest file to pass on all 12 used 42 bytes, with a mean of 91.38% and a minimum of 90.46%.

<figure id="fig-1">
<!-- chart -->
<figcaption>Each point is a mean over 12 restarts with a fixed file. Stroke accuracy was 89.32% at 38 bytes and 90.37% at 39 bytes. Each file was optimized separately. Performance between the points is unknown.</figcaption>
</figure>

<!-- graphic: budget-en -->

At 75 bytes, the class representatives averaged 83.21% and the edited images averaged 90.66%. The two sets shared their format and training procedure. The edits won all 12 pairs by an average of +7.46 percentage points. Other ways of selecting real examples could narrow that gap.

<!-- graphic: digits-en -->

Storing ten 12 × 12 images at 1 bit per pixel takes 180 bytes. The 39-byte file divides 50 vertices unevenly. The digit 1 needs 2 points and the digit 8 uses 7. Select 39 and 40 bytes to see the only change, the shape of the digit 3. The mean gain was +0.05 percentage points, and the winner varied by seed.

<details>
<summary>Accounting for vertices, labels and decoding</summary>

- Each digit connects 2 to 8 distinct points on an 8 × 8 grid. Reversing a path draws the same strokes. After removing this symmetry, the codec orders combinations of ten paths by total vertex count. A single integer rank recovers both the length of every path and its coordinates. Digit order is fixed at 0 through 9.
- Each pixel takes the value 1.08 minus its distance to the nearest segment, clipped to the range 0 to 1. The grid, this rule, digit order and learner are shared in advance. The pixel format assumes an agreed shape at each size. The decoder contains no digit templates.
- A separate NumPy program for each file includes reconstruction and labels. With the points represented as characters, the 39-byte strokes take 315 bytes of Python and the 75-byte pixels take 226 bytes. The latter is the shortest tested program to reach 90%. Each is a second encoding that restores the same inputs. Both omit training code and the resulting CNN.
- At 39 bytes the sample standard deviation was 0.48 percentage points and the 95% t interval for the mean was 90.06% to 90.67%. The paired interval for editing at 75 bytes was +6.44 to +8.47 points. For 40 minus 39 bytes it was −0.16 to +0.27 points. These intervals cover restart variation only. They omit uncertainty from changes to the test set, synthesized file or architecture, with no adjustment for multiple comparisons.
- A post hoc sensitivity check resampled the 12 restart indices and 10,000 image indices separately with replacement, using stored predictions. Across 10,000 draws, the central 95% of means ranged from 89.82% to 90.90% for 39 bytes and 90.82% to 91.92% for 42 bytes. Treating images as independent misses potential correlation among examples from the same writer.

</details>

### [Answered] How much does the same 39-byte file teach without augmentation?

Repeating the ten images unchanged produced 65.99%. Varying position, slant, local shape and stroke width raised accuracy to 90.37%. Drawing from all 60,000 images for the same 1,000 updates yielded 97.71%.

<figure id="fig-2">
<!-- chart -->
<figcaption>With augmentation the 39-byte file reached 86.44% at 100 updates, 89.95% at 700 and 90.37% at 1,000. The final gain over the unchanged examples was 24.38 percentage points.</figcaption>
</figure>

How tightly the examples can be compressed depends on the rules shared with the learner and on the accuracy loss one can tolerate. The 39-byte set trailed full-data training by 7.35 percentage points. A tolerance of 1 percentage point rules out every ten-example file tested. The highest score was 91.91% for 180 bytes of edited pixels.

The trained CNN occupied 20,072 bytes of weights and state in every condition. A [365-byte pen-spinning program](https://trinkle23897.github.io/beating-neural-nets/#en-appendix-unitree) controls the hand directly. The 39 bytes measured here are examples for a learner.

## Related work

The [transfer experiment](/experiments/mnist-transfer/) used the same 42-byte file with five architectures and new seeds 9401–9412. Here the 12 restarts use seeds 8201–8212 to compare file sizes for one learner.

- [On the Complexity of Teaching](https://www.sciencedirect.com/science/article/pii/S0022000085710033) asks how many examples a teacher must reveal to specify a target concept uniquely. Here the criterion is test accuracy under a fixed learner.
- [Dataset Distillation in 2018](https://www.tongzhouwang.info/dataset_distillation/) held the model fixed and synthesized training examples. Ten MNIST images reached 93.8% with known initial weights. Fresh initializations and 1,000 updates here preclude a direct comparison.
- [Soft-label distillation in 2019](https://arxiv.org/abs/1910.02551) learned target distributions and taught ten MNIST classes with five images. Counting images leaves the information in the targets out of view.
- [A 2025 rate–utility study](https://arxiv.org/abs/2507.17221) counted bits per class for examples, labels and decoder parameters. This experiment measures the actual sizes of binary files and separate Python encodings with reconstruction code.

## Acknowledgements

[MNIST](https://keras.io/api/datasets/mnist/) is by Yann LeCun, Corinna Cortes and Christopher J. C. Burges. The adapted digits are available under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
