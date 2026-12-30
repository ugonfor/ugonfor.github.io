---
layout: experiment
title: "Can 345 bytes teach a classifier to read MNIST?"
date: 2026-12-29
categories: [tech]
listed: true
reproduction: true
author: human
takeaway: "One image per digit fit into 345 bytes and trained a fresh CNN to 91.24% mean accuracy. Shrinking the training file left the model size unchanged. Adding a matcher to the same ten images produced a 961-byte classifier that scored 91.12% without further training."
---

## Setup

[Jiayi Weng’s pen-spinning video](https://x.com/Trinkle23897/status/2137789994047852852) shows a [365-byte controller](https://trinkle23897.github.io/beating-neural-nets/#en-appendix-unitree) that encodes 8 hand poses and a rule for where to start the cycle. What if that space held **training data** for a classifier?

The source was 60,000 training images from [MNIST](https://keras.io/api/datasets/mnist/). Each fresh convolutional neural network (CNN) learned from the digits and labels decoded from one small file. The first comparison varies how the file is made, holds its size fixed and counts correct answers on 10,000 test images. [Code and raw results](#files) are available below.

<details>
<summary>Training and evaluation protocol</summary>

- A central 24×24 crop of each 28×28 grayscale image was averaged in 2×2 blocks to form a 12×12 input. The small files use a binary threshold of 0.35. The test images and the full-data reference retain grayscale values.
- Shuffling the training split with seed 20261229 left 55,000 examples for development and 5,000 for validation. The choice among 7 finalists used the highest mean validation accuracy over 3 seeds. Once the protocol was fixed, all 60,000 training images were available for building the final files. The official test set played no part in this choice.
- The seeds were 1103, 2207, 3301, 4409 and 5519. Initial weights matched within seed and width. Comparisons at equal file size shared sampling order and transformations. Each run drew batches of 64 with replacement for 1,000 AdamW updates. A cosine schedule reduced the learning rate from 0.004 to 0.00015.
- Each block uses a 3×3 convolution, batch normalization, ReLU and 2×2 max pooling. The default widths are 12 and 24 channels. A linear layer classifies the resulting 3×3×24 values. Training includes changes in geometry and stroke thickness unless specified.
- Means and sample standard deviations cover 5 seeds. The 95% intervals are paired t intervals over seed-level accuracy differences. They describe variation across runs on the same test set and omit uncertainty from sampling new handwriting. No test images were excluded.

</details>

## Experiments

### [Answered] How well can one image per digit do in 345 bytes?

The CNN trained on ten distilled images averaged 91.24% accuracy. Representatives at the same size reached 85.64% and random samples reached 68.94%. Distillation improved all five pairs relative to the representatives. The mean gain was +5.60 pp with a 95% interval of +4.45 to +6.74 pp.

Ten binary images of 12×12 pixels take 1,440 bits, or 180 bytes. Base85 turns those into 225 bytes of text. The Python code to unpack them and assign labels from 0 through 9 takes 120 bytes. The resulting **345 bytes** exclude the search, the trainer and the libraries.

<figure id="fig-1">
<!-- chart -->
<figcaption>From left to right the files contain 1, 2, 5 and 10 examples per digit. At 2,370 bytes the mean gain over representatives shrinks to +0.46 pp. Its 95% interval of −0.12 to +1.04 pp includes 0.</figcaption>
</figure>

Start with a representative and flip one or two pixels to create 6 candidates. Apply the same transformations to all 7 images, including the original. Keep the one that best covers the handwriting in the group. Repeat for 100 rounds. **The image search uses no neural network or gradients.** Training the classifier from the resulting file uses both.

<!-- graphic: digits-en -->

At seed 1103, the search changed 115 of 1,440 pixels. Correct answers on the 974 test eights increased from 435 to 837. Across all five runs, recall for 8 rose from 47.68% to 84.46%. Recall for 4 fell by 3.93 pp.

<details>
<summary>Scoring the candidates and results by seed</summary>

With one example per digit, the representative is the real image closest to the class mean in Euclidean distance. For multiple examples, 12 rounds of k-means within each digit produce groups. The nearest member of each group to its center becomes the representative. Binarizing these examples gives both the representative baseline and the starting point for distillation.

Each round compares 128 real examples from the same group to 64 transformed views of each candidate. The feature vector concatenates 144 pixels and 144 pooled absolute differences in four directions, then scales to unit length. The score averages the cosine distance from each real example to its nearest view. It also adds 0.15 times the reverse average and 0.025 times the sum of the horizontal and vertical mean absolute pixel differences. The lowest score wins.

| Seed | Random | Representative | Distilled | Distilled − representative |
| --- | ---: | ---: | ---: | ---: |
| 1103 | 70.87% | 84.48% | 91.14% | +6.66 pp |
| 2207 | 64.04% | 87.14% | 91.33% | +4.19 pp |
| 3301 | 72.40% | 85.35% | 90.66% | +5.31 pp |
| 4409 | 67.77% | 85.55% | 91.53% | +5.98 pp |
| 5519 | 69.63% | 85.68% | 91.52% | +5.84 pp |
| Sample SD | 3.22 pp | 0.96 pp | 0.36 pp | 0.92 pp |

</details>

<details>
<summary>Follow-up experiment · What if only the 8 changes?</summary>

Substituting the distilled 8 into the ten representatives raised overall accuracy from 85.64% to 89.08%. The average net gain was 343.8 correct answers, of which 340.0 came from test eights. Restoring only the original 8 to the fully distilled set lowered accuracy from 91.24% to 88.53%.

<!-- graphic: single-en -->

This exploratory comparison followed inspection of the test results by digit. Changing each of the 10 digits in both directions for 5 seeds required 100 fresh fits. With only the 3 edited, the average gain was 71.8 correct answers overall, just 0.4 of them on threes. An edit can change predictions on other digits. The `swaps` folder in the archive records all conditions and their timings separately.

</details>

### [Answered] Can the same ten images simply be repeated?

The same file scored 59.35% with unchanged images, 86.59% with changes in shape and 91.24% with changes in both shape and stroke thickness. The variety produced during training accounts for much of the accuracy achieved with 345 bytes.

<figure id="fig-2">
<!-- chart -->
<figcaption>The shape-only and full augmentation runs used identical geometric distortions. Adding stroke thickness variation raised accuracy by a mean of +4.64 pp.</figcaption>
</figure>

<details>
<summary>Transformations and training cost</summary>

The training pipeline rotates, shears, rescales and translates the images. Interpolating a displacement field from a 3×3 grid bends the strokes locally. Moving each pixel partway toward the maximum or minimum in a 3×3 neighborhood changes the thickness. Only training images receive these transformations.

The fixed update count leaves training speedups untested. Preparing a default file took an average of 0.05 seconds for selection and 2.87 seconds for distillation. This one-time cost is separate from the cost of training classifiers on each file.

</details>

### [Answered] Does shrinking the training file shrink the model?

With 12 channels in the first layer, all three conditions stored 20,072 bytes of model state. Changing the training file changed accuracy. Reducing the model size required a separate choice, such as using fewer channels.

<figure id="fig-3">
<!-- chart -->
<figcaption>At 12 channels the full training split scored 97.60%, the 2,370-byte file scored 95.87% and the 345-byte file scored 91.24%. Each condition drew 64,000 items with replacement.</figcaption>
</figure>

<figure id="fig-4">
<!-- chart -->
<figcaption>Reducing the width from 12 channels to 8 brought state storage from 20,072 bytes to 11,096 bytes. Accuracy with the 345-byte file moved from 91.24% to 90.47%.</figcaption>
</figure>

<details>
<summary>Which model bytes count?</summary>

The default CNN has 4,942 trainable FP32 parameters totaling 19,768 bytes. Batch normalization adds 304 bytes of running means, variances and integer counters. Sizes count the consecutive tensor contents. They exclude model definitions, container overhead, the optimizer and working memory. The width comparison used full precision and no pruning.

</details>

**Can the CNN itself fit the original budget?** In a follow-up, a 4/8-channel CNN took 4,424 bytes before compression. At two bits each, its 1,044 weights used 261 bytes. A scale and a bias per output added 88 bytes, including the effect of batch normalization. The result was a **349-byte model file** with a separate NumPy reader.

With the ten distilled digits, rounding only at export gave 74.87%. Rounding on the last 800 of 1,000 training updates raised that to 85.25%. Both files used 349 bytes. For the same model, using 100 distilled digits gave 89.88% and using all 60,000 gave 88.32%. The 95% interval for the difference ran from −2.41 to +5.53 pp. That uncertainty prompted a repeat.

With **32 fresh seeds**, 100 distilled images gave 89.28% and all 60,000 gave 89.67%. The difference was −0.40 pp with a 95% interval from −1.75 to +0.95 pp. The initial lead disappeared. At 349 bytes the benefit of editing was clearer with ten images. The distilled set scored 83.92% against 78.64% for the representatives and led in 29 of 32 pairs. With 100 images the corresponding gain was only +0.02 pp.

<details>
<summary>See the 32 pairs and compare model sizes</summary>

<!-- graphic: pairs-en -->

The first five seeds and the 32 new ones use the same test images. Each new seed reruns image selection, editing, initialization and training. The two model sizes use the same images. Every prediction comes from the saved model after reloading it. The 610-byte model uses four bits per weight. The files under `packed` and `repeat` in the archive contain the separate experiments and both sets of results.

</details>

### [Answered] Can a 345-byte training file also drive a classifier directly?

Adding 616 bytes of matching code produced a 961-byte program that averaged 91.12% accuracy without training a CNN. On load it makes 1,024 variations per digit. Each digit gets the sum of its four highest similarity scores. The largest sum wins.

<figure id="fig-5">
<!-- chart -->
<figcaption>With one unmodified template per digit, accuracy was 74.02%. With 1,024 views it reached 91.12%. Applying the same method to the original representatives yielded 87.46%.</figcaption>
</figure>

<!-- graphic: try-en -->

Running the small source file requires NumPy and SciPy. The template array alone takes 10 × 1,024 × 144 × 4 = **5,898,240 bytes**. A disk budget and a working-memory budget lead to different choices.

<details>
<summary>What the browser example reproduces</summary>

The example uses the prespecified first seed, 1103. On that file the direct matcher got 9,127 correct, the original CNN got 9,114 and the 349-byte CNN got 8,513. The browser implements the matching procedure with transformation coefficients generated in Python. It also reads the 349-byte model directly. Each implementation matched its Python predictions on all 10,000 test images. The interface and drawing tool are separate from the 961 bytes. Files for other seeds are available in the pixel comparison above.

The distilled files vary across seeds. The one-per-digit representatives are fixed, and the direct classifier always draws the same transformations at seed 42, so the direct baseline repeats exactly. Direct matching minus the CNN averaged −0.12 pp with a 95% interval from −0.93 to +0.70 pp. That leaves the relative ranking uncertain.

</details>

## Related work

Three follow-ups reuse parts of this study. They isolate [one digit](/experiments/mnist-one-edit/), compare [two ways of rounding a model](/experiments/mnist-packed-cnn/), and [repeat the comparison on 32 new seeds](/experiments/mnist-repeat/). All four pages share one reproduction archive.

- [Dataset Distillation](https://www.tongzhouwang.info/dataset_distillation/) trained a classifier from a fixed initialization using ten synthetic MNIST examples. This study tracks multiple initializations and the file size.
- [Dataset Condensation with Distribution Matching](https://arxiv.org/abs/2110.04181) matches distributions in feature space. The experiment here uses hand-computed directional differences and nearest distances.
- [Dataset Distillation as Data Compression](https://arxiv.org/abs/2507.17221) counts the costs of samples, labels and decoding. This study measures actual Python file lengths. Differences in resolution and training make direct score comparisons difficult.
- [Quantized Neural Networks](https://arxiv.org/abs/1609.07061) explores low-precision training. The compression follow-up rounded weights while using floating-point activations.

## Acknowledgements

The [MNIST](https://keras.io/api/datasets/mnist/) data are from Yann LeCun, Corinna Cortes and Christopher J. C. Burges. Example images and transformed digit data are provided under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).

An Apple M4 CPU ran Python 3.12.12, NumPy 2.2.6, SciPy 1.15.3 and PyTorch 2.9.1. The ledger below gives elapsed times for the 11 main groups. The single-image substitutions took 239.86 seconds, model packing took 85.31 seconds and the 32-seed repeat took 563.76 seconds. The ledgers exclude development and verification. Some runs overlapped in time.
