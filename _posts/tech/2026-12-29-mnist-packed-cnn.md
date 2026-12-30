---
layout: experiment
title: "How well can a 349-byte CNN read MNIST?"
date: 2026-12-29
categories: [tech]
listed: true
reproduction: true
author: human
takeaway: "A CNN learned from ten digits in a 345-byte file and fit in 349 bytes. Rounding the weights after training gave 74.87% accuracy. Rounding them during training gave 85.25%."
---

## Setup

The [pen-spinning controller](https://trinkle23897.github.io/beating-neural-nets/#en-appendix-unitree) suggested a 365-byte budget for the inference parameters of a CNN. The earlier MNIST experiment fit one distilled image per digit in 345 bytes. Training on those images produced 20,072 bytes of default model state and 4,424 bytes after shrinking the two layers to 4 and 8 channels. This study gives the smaller model fewer bits per weight.

This comparison followed the first results. Every score uses all 10,000 test images after saving the model and reopening it in NumPy. Alongside the [run records](#files), the primary reproduction archive contains the models by seed and the inference code under `packed/mnist-packed-cnn`.

<details>
<summary>Training and file format</summary>

- The first convolution has 36 weights, the next 288 and the linear classifier 720, for 1,044 in total. Two bits each take 261 bytes. Fold batch normalization into the scale and bias of each output channel. Two 16-bit numbers per output add 88 bytes for 22 outputs.
- The first 88 bytes alternate scales and biases in little-endian order. Read remaining codes most significant bit first. Map 2-bit codes 0, 1, 2, 3 to −3, −1, 1, 3 and multiply by the output scale. The 4- and 8-bit encodings also use evenly spaced odd integers. The reader infers the precision from the file length.
- All runs start with 200 full-precision updates. Quantization-aware training rounds the weights on the next 800 forward passes and passes gradients straight through the rounding operation. Post-training quantization keeps full precision for all 1,000 updates and rounds at export. Both use the same file format.
- Seeds were 1103, 2207, 3301, 4409 and 5519. Within a dataset and seed we matched initialization, batches and handwriting transformations. The full-data and two distilled conditions reproduced the original uncompressed states byte for byte. Each of four datasets and five seeds used one full-precision fit and three fits with rounding, for 80 fits and 120 compressed files.
- Means and sample standard deviations describe the runs. The 95% intervals use paired t statistics over five seeds with fixed test data. An Apple M4 CPU ran Python 3.12.12, NumPy 2.2.6, SciPy 1.15.3 and PyTorch 2.9.1.

</details>

## Experiments

### [Answered] Does rounding during training help at 349 bytes?

Training on ten distilled digits before rounding the weights to 2 bits gave 74.87% accuracy. Rounding during training gave 85.25%. All five pairs improved. The mean gain was +10.38 pp with a 95% interval from +2.47 to +18.29 pp.

<figure id="fig-1">
<!-- chart -->
<figcaption>From left to right the files use 2, 4 and 8 bits per weight. The uncompressed 4,424-byte state scored 87.25%. The 349-byte model with rounding during training averaged 2.00 pp less.</figcaption>
</figure>

The standard deviation was 6.62 pp for rounding after training and 2.37 pp for rounding during training. The first 349-byte model got 8,513 correct. An independent reader using 64-bit floating point agreed on all 1,200,000 predictions across 120 exports. File sizes exclude the network definition, inference code, libraries and working memory.

### [Answered] How much does the training file matter at 349 bytes?

With quantization-aware training, ten representatives gave 77.21% and the ten edited versions gave 85.25%. The mean gain was +8.04 pp with a 95% interval from +2.52 to +13.57 pp.

<figure id="fig-2">
<!-- chart -->
<figcaption>With ten distilled images per digit the 349-byte classifier scored 89.88%. With all 60,000 originals it scored 88.32%. The ranking reversed at 610 bytes.</figcaption>
</figure>

The mean difference between 100 distilled examples and the full training set was +1.56 pp with a 95% interval from −2.41 to +5.53 pp. Two seeds favored the full training set. The uncertainty prompted a repeat on 32 new seeds under `repeat` in the reproduction archive.

## Related work

The [345-byte training files](/experiments/mnist-training-bytes/) came from the first experiment. A [repeat on 32 new seeds](/experiments/mnist-repeat/) checks how often the initial ranking holds. The [shared archive](#files) contains the packed models and their predictions.

[Quantized Neural Networks](https://arxiv.org/abs/1609.07061) investigated training with low precision. Here the weights were quantized and the activations used floating point. [Jacob and colleagues](https://arxiv.org/abs/1712.05877) studied integer-only inference. Our outcomes are file size and accuracy.

## Acknowledgements

The [MNIST](https://keras.io/api/datasets/mnist/) data are from Yann LeCun, Corinna Cortes and Christopher J. C. Burges. Original examples and adapted digits in the shared archive are available under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
