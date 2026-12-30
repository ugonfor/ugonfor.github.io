---
layout: experiment
title: "Can ordinary JPEG replace a custom CIFAR-10 training file?"
date: 2026-12-31
categories: [tech]
listed: false
publishToNotebook: true
author: human
reproduction: true
takeaway: "JPEG reached about 18× compression. The largest mean loss across five models was 1.19–1.31 percentage points for JPEG around 8.5 MB and 0.65 for the 8.61 MB whole-image DCT. Default JPEG with a shared header cost 14.86 MB and lost 0.33 points."
---

## Setup

The 50,000 [CIFAR-10](https://www.cs.toronto.edu/~kriz/cifar.html) training photos and labels occupy 153.65 MB. An earlier experiment stored them in 8.61 MB with one DCT per image channel. Can a standard [Pillow JPEG encoder](https://pillow.readthedocs.io/en/stable/handbook/image-file-formats.html#jpeg) preserve as much accuracy at the same budget across several models? The [record and code](#files) document both comparisons.

<details>
<summary>Counting bytes and matching photos</summary>

A raw record contains 3,072 RGB bytes and one label byte. We shuffled within classes and cycled through the ten classes in the same order under every condition. The zero-based index modulo 10 gives the label. This reordering discards the original file order.

One MB is one million bytes. We counted file headers and end markers. We excluded filenames, disk allocation and shared decoder software. No trained weights, external images or test examples appear in any training file. The 10,000 test images were left uncompressed.

We used local CPUs, Python 3.12.12, Pillow 11.3.0, libjpeg-turbo 3.1.1, NumPy 2.2.6, SciPy 1.15.3 and PyTorch 2.9.1. The archive includes predicted class IDs, tables and code. It omits the photographs and encoded training files. You can verify accuracy from saved predictions alone. To reproduce file sizes and RGB errors, obtain the official CIFAR-10 binary archive and follow the README for replay.py and validate_inputs.py.

</details>

## Experiments

### [Answered] Why do individual JPEGs take up 46 MB?

At the default quality of 75, the 50,000 files totaled 46.01 MB. Each had the same 623-byte header. Keeping one copy brought the total to 14.86 MB and still let us recover every JPEG byte for byte.

<figure id="fig-1">
<!-- chart -->
<figcaption>The gap between separate files and a shared header stays at 31.15 MB across the measured quality settings. The two lower curves track a bundle of individual scans and one large JPEG.</figcaption>
</figure>

For the bundle, we restore the common header before decoding each photo independently. For the sheet, we arranged 250 photos across and 200 down, then saved a single 8,000 × 6,400 JPEG. An ordinary photo viewer can open the sheet directly.

To keep ordinary files with standard tools, we also put the individual JPEGs in a **tar.gz** archive. This took 16.15 MB at Q75 and 9.76 MB at Q37. We extracted both archives and checked all 50,000 files in each against their original JPEGs. This additional packaging check preserves exactly the same training inputs.

<details>
<summary>Where did the 31.15 MB go?</summary>

A default JPEG averaged 920.14 bytes. The repeated 623 bytes include the quantization tables, Huffman tables and frame description. Removing 49,999 redundant copies saves exactly 31,149,377 bytes. Each scan retains its end marker. We independently encoded all 50,000 photos at Q75 and Q37 and compared them one by one with the reconstructed JPEGs.

Optimizing the coding tables separately for each Q75 JPEG yielded 30.15 MB. The Q75 sheet took 14.78 MB with default tables and 14.61 MB with optimized tables. Both sheets decoded to identical pixels. The plot contains ten measured quality settings. The tar.gz archives include filenames 00000.jpg through 49999.jpg and file metadata, with gzip set to level 6.

</details>

### [Answered] How much accuracy does JPEG cost under 8.61 MB?

The largest mean loss among five models was 1.19 percentage points for the sheet and 1.31 for independent JPEGs. The whole-image DCT lost 0.65 points. The 32 × 32 CNN was the most affected model in all three cases.

We chose each quality using file size before training. For independent scans, Q37 needed 8.53 MB and Q38 needed 8.70 MB. For the sheet, Q38 needed 8.51 MB and Q39 needed 8.63 MB. We used the lower level in each pair to stay within 8,612,869 bytes.

<figure id="fig-2">
<!-- chart -->
<figcaption>For each model, average the accuracy loss over paired seeds. The plot shows the largest of those five averages at each checkpoint. The decision uses step 1,000.</figcaption>
</figure>

<!-- graphic: learn-en -->

The 32 × 32 CNN trained on raw photos reached 62.391% accuracy. The DCT file beat Q37 by 0.655 points with a paired 95% interval of 0.437 to 0.874 over 40 seeds. It beat Q38 by 0.538 points with an interval of 0.282 to 0.794. Across the remaining four learners trained on 12 × 12 inputs, both JPEGs lost at most 0.47 points on average.

With more storage, Q75 with one header used 14.86 MB compared with 27.48 MB for three-bit RGB. Q75 also had the smaller maximum mean accuracy loss, 0.33 against 0.54 points.

**How small can the file be at a one-point tolerance?** By the mean alone, the smallest candidate was the 7.40 MB DCT with steps of 34 and 42. It lost 0.790 points with an upper limit of 1.056. Requiring the upper limit to stay within one point left the 8.61 MB DCT as the smallest of the 17 candidates to qualify. Its upper limit was 0.962 points, compared with 1.645 for Q37 and 1.505 for Q38. This establishes a working size for the tested learners and schedule. We did not train at every JPEG quality or determine the intrinsic information content of CIFAR-10.

**Does a larger model stay within one point?** In an earlier six-layer CNN test, mean accuracy over 5 seeds after 6,000 updates was 85.426% on the original and 83.032% on the 8.61 MB DCT file. The drop was 2.394 percentage points. We did not train that model on JPEG in this comparison.

**How much did the colors change?** Across all 50,000 training images, the mean absolute difference per RGB channel was 7.02 for the whole-image DCT, 8.24 for Q37 and 8.31 for Q38. Compare the center and border separately below. These errors measure changes in color. The classification scores above come from the training runs.

<!-- graphic: pixels-en -->

**Three-bit RGB** rounds each red, green and blue value to one of eight equally spaced levels spanning 0 to 255. A value of 150 becomes 146. We compared packed indices with lossless compression of the indices or their differences across channels and neighboring pixels, and kept the shortest file.

**Standard JPEG** separates brightness from two color differences and halves the width and height of each color difference. Apply a discrete cosine transform (DCT) to each 8 × 8 block. The resulting coefficients describe gradual and rapid changes. Round them with frequency-specific steps and store them using Huffman codes. Lower Q generally means coarser rounding.

**Whole-image DCT** uses brightness (R+2G+B)/4 and color differences (R−B)/2 and G minus brightness. Apply a separate 32 × 32 transform to each. Keep the low-frequency 27 × 27 region for brightness and 14 × 14 for each color difference. Divide the first set by 34 and each of the other sets by 21, then round. Traverse these integers diagonally and encode them using probabilities adapted to nearby values. A brightness coefficient of 75 rounds to 2 after division by 34, so it decodes to 68. The steps 34 and 21 use a different scale from JPEG quality.

<details>
<summary>Does the sheet mix colors across photos?</summary>

With Q fixed at 38, we compared independent decodes against crops of the sheet. All 45 million interior pixels in the 30 × 30 centers matched. We found 6,045,266 differing pixels in the one-pixel borders. Chroma interpolation can reach across a photo boundary. The Q37 bundle retains independent decoding. Comparing Q37 and Q38 changes both quality and layout.

</details>

<details>
<summary>How did we pair the five models?</summary>

An average-pooling CNN, a residual CNN, an MLP and a Mixer received 12 × 12 images. A three-layer CNN received 32 × 32 images. Seeds ran from 26001 to 26020 for the first three and through 26040 for the last two. All learners started from scratch with matched initial weights, sampling and augmentation streams. AdamW took 1,000 steps of 64 photos each. We saved the test predictions at steps 100, 400 and 1,000.

We reused archived predictions for the original, RGB and whole-image DCT runs. The new fits used Q75, Q37 and Q38. We required the largest of the five one-sided paired t upper limits to stay within one percentage point. We used a tail probability of 0.05/17 for the 14 previous files and three new JPEG inputs. Direct comparisons between two files use descriptive, unadjusted two-sided 95% intervals for paired differences.

We recounted 79.8 million predictions from three checkpoints for 420 new fits and 2,240 earlier ones. One baseline replay matched the initial and final weights and predictions at every checkpoint. The new training took 22 minutes 51 seconds with seven CPU workers. The measured phases including preparation and checks took about 23 minutes 16 seconds. Concurrent input checks and earlier training are excluded from the sum.

The same test set appears throughout. The intervals reflect seed variation conditional on those test images.

</details>

## Related work

- [JPEG standard T.81](https://www.w3.org/Graphics/JPEG/itu-t81.pdf) describes the 8 × 8 transform, quantization and Huffman coding. Here we also isolate the cost of storing many small files.
- [Pillow's JPEG options](https://pillow.readthedocs.io/en/stable/handbook/image-file-formats.html#jpeg) control quality, chroma subsampling and coding optimization.

## Acknowledgements

We used the public [CIFAR-10](https://www.cs.toronto.edu/~kriz/cifar.html) binary training and test splits from the University of Toronto. All runs used local CPUs.
