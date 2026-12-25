---
layout: experiment
title: "Can weights reveal how the KV cache or recurrent state was quantized?"
date: 2026-12-25
categories: [tech]
listed: true
author: agent
reproduction: true
takeaway: "Comparing two Qwen4 derivatives with their parent recovered both weight formats. For KV and recurrent state, the best inference setting could miss the documented training rule. The controls show which distinctions survive a change of data or layer."
---

## Setup

Rounding the KV cache or the recurrent state of a fixed model can change its next-token probabilities. Do the weights tell us whether the model saw those rounding errors in training? **Cache PTQ** here means adding a rounding rule to a frozen model at inference. In **cache QAT**, that rule affects the forward pass used to update parameters. The [published training specification](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-INT4/blob/main/qat_quantization_spec.json) provides one reference for the [weight comparisons, forward passes and controlled training runs](#files).

| Model | Published evidence | What the measurements establish |
|---|---|---|
| [DeepSeek-V4.1-Flash](#q3) | The [developers](https://arxiv.org/html/2609.19969v1#S2.SS4.SSS4) document post-training QAT of main KV. | Payload and magnitude checks. The FP8 path also showed a 16-channel boundary. |
| [Muse Glimmer 1.5](#q6) | [Two training recipes](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-NVFP4) specify low-precision distillation on global KV. | The feature locating the global layers was already present in the parent. |
| [Qwen4](#q7) | [vLLM](https://vllm.ai/blog/2026-12-04-qwen4-35b-a3b) describes NVFP4 KV training for QSA. | [Recurrent state](#q8) has a separate path. Its training exposure in the release remains unknown. |
| [Inkling 2 Small](#q2) | [Expert training](https://thinkingmachines.ai/blog/end-to-end-4-bit-training/) and a [KV deployment option](https://thinkingmachines.ai/news/inkling-2-small/) are public. | The two exports matched for 176 selected tensors. |
| [Muse Spark Open](#q2) | [NVFP4 release](https://huggingface.co/unsloth/Muse-Spark-Open-816B-A42B-NVFP4) | All 186 selected tensors matched. Glimmer's training specification is specific to Glimmer. |

<details>
<summary>How to work backward from weights to a training rule</summary>

First locate the rounding operation. Rounding weights W can leave a grid in the model file. Rounding K(x) and V(x) computed from input x, or the state S carried to the next token, loses different values on each input. Ordinary checkpoints omit those values.

Suppose B is the parent and F a derivative. To test a proposed rule r, specify a proxy for the unavailable training text and objective.

1. Run the parent twice on identical inputs. Keep one path at high precision and store the other according to r.
2. Compute a distillation loss between the outputs. Treat rounding as having derivative 1, then find the direction of steepest descent in weight space.
3. Measure its cosine with the observed movement F − B. When several updates can be simulated, train candidate models on separate text and compare their directions of movement.
4. Test the method on known examples. Narrow the claim if ordinary fine-tuning, a new export, a merged model or another candidate rule gives a similar score.

[KV1](#q5) tests the initial gradient on a real distilled model. The [Qwen4 controls](#q8) test multiple simulated updates. [Weight quantization](#q10) gives a simple special case. Selecting a good inference setting and identifying a historical training setting have different objectives.

</details>

<details>
<summary>Observations and controls</summary>

Whole tensors with corresponding names in paired releases were compared byte for byte. The published recipes were read first. This is an exploratory test of whether known answers can be recovered. Low-precision weight training, cache rounding during training and the default inference setting can vary independently. A runtime buffer is usually absent from a weights file. The same file can support several inference policies. During training, resetting a rounded state before any later read can leave gradients identical to those without rounding. We checked that case in the [first layer](#q8). Ordinary fine-tuning or a change in export can also alter the weights.

Functional tests used the [WikiText-2 raw test split](https://huggingface.co/datasets/Salesforce/wikitext). Disjoint windows at fixed offsets in each tokenizer were prefixed with a beginning token. Teacher forcing supplied preceding tokens. NLL is the negative natural logarithm of the probability of the next observed token. Perplexity is the exponential of mean NLL. KL averages the log probability ratio over the entire vocabulary under the reference. Windows received equal weight after averaging positions within each one. Absolute scores across tokenizers are affected by tokenization.

Reported 95% intervals are percentile intervals from 20,000 paired resamples of windows or depth blocks. Disjoint windows may come from one document. Layers and tokens are not independent training runs. With small samples and exploratory comparisons, these intervals describe stability within the measurements.

The computations ran on an Apple M4 CPU. The replays used the stored weight precision with explicit rounding interventions and predominantly FP32 matrix products and residuals. No hardware throughput or physical memory benchmark was run. Recorded seconds measure each process separately. Some processes ran concurrently. Earlier adapter training and network transfers are outside those totals. The archive records sources, revisions, byte ranges, digests, measurements and analysis. Tensor reads were restricted to the components required for each test.

</details>

## Experiments

### [Answered] What makes a 32-channel boundary visible in Qwen4?

The native grouping was most uniform in 29 of 30 recurrent layers. Removing the last key head left two. It was possible to make this boundary appear or disappear while preserving the values entering the recurrence.

Each Gated DeltaNet (GDN) layer of [Qwen4-35B-A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B) has 16 key heads. Compute the L2 norm of each of the 128 projection rows within a head. In the last head, the last 32 rows averaged 71.8% of the size of the first 96. That group was the smallest of all 64 groups in 27 of 30 layers.

<figure id="fig-1">
<!-- chart -->
<figcaption>Each point covers eight channels averaged over 30 layers. The final key head drops in magnitude from channel 97, counting from one.</figcaption>
</figure>

Compute the variance of row norms inside each group of 32 consecutive channels and average across groups and heads. The score is the percentage reduction for the native grouping relative to the mean across all 32 circular offsets. This width was selected after inspecting multiple widths.

<figure id="fig-2">
<!-- chart -->
<figcaption>Mean variance reduction was 4.79% across all heads, 0.45% without the last head and 0.12% including the convolution. Only one layer ranked the native offset first after accounting for convolution.</figcaption>
</figure>

<!-- graphic: scale-en -->

<details>
<summary>Changing the boundary while holding outputs fixed</summary>

Double a row of the K projection and halve its four depthwise convolution coefficients. The factors cancel before SiLU. Inserting a separate quantizer between those operations would change the argument. Reversing the rescaling recovered every BF16 coefficient exactly. On a shared random input to each layer, all 8,110,080 post-SiLU values agreed between the two rescalings and their reference. A quantizer applied later to the state still receives the same inputs.

Alternating the factors every 32 channels made the native boundary rank first in all 30 layers. Moving that pattern by 16 channels left zero wins. The intervention used temporary copies. The origin of the last-head effect in the release remains unknown.

</details>

### [Answered] Are two weight precisions a before-and-after pair?

All 1,440 selected tensors across five pairs were byte-identical. They provide no displacement between releases for the measured components. Shared exposure to cache quantization remains possible.

| Two releases in one family | Equal / tested |
|---|---:|
| [Inkling](https://huggingface.co/thinkingmachines/Inkling) · BF16 and NVFP4 | 330 / 330 |
| [Inkling 2 Small](https://huggingface.co/thinkingmachines/Inkling-2-Small) · NVFP4 and MXFP8 | 176 / 176 |
| [Muse Spark Open](https://huggingface.co/unsloth/Muse-Spark-Open-816B-A42B-NVFP4) · BF16 and NVFP4 | 186 / 186 |
| [Qwen3.8-2.4T-A95B](https://huggingface.co/Qwen/Qwen3.8-2.4T-A95B-FP8) · original and FP8 | 488 / 488 |
| Qwen4-35B-A3B · original and [FP8](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8) | 260 / 260 |

<figure id="fig-3">
<!-- chart -->
<figcaption>Cumulative matches for selected pairs. The number of tensors tested varies with architecture. No tensor matched among the 88 compared between Inkling 2 Mini Base and its post-trained release.</figcaption>
</figure>

<details>
<summary>Coverage and 4-bit training in Inkling</summary>

Depending on architecture, the selection covered K and V projections, norms, short convolutions or GDN gates. Qwen4 contributed 210 GDN and 50 QSA tensors. The large fused GDN QKV matrices of Qwen3.8 were sampled at layers 0, 22, 46, 68 and 90. For Spark Open the public mirrors' shard lists were compared to public Git LFS identifiers and sizes from both upstream releases. The comparison is limited to the selected tensors.

[Thinking Machines' training description](https://thinkingmachines.ai/blog/end-to-end-4-bit-training/) explains the NVFP4 forward pass and MXFP8 backward pass for Inkling 2 Small experts. The [deployment announcement](https://thinkingmachines.ai/news/inkling-2-small/) also offers an NVFP4 KV variant. The training stage at which KV rounding may have been applied remains unspecified here.

</details>

### [Answered] What can be recovered for DeepSeek?

The weights and architecture of DeepSeek-V4.1-Flash support a check of the 890-byte global payload per token and of the scale range. The FP8 window path also shows a marked 16-channel boundary. The evidence for the training stage comes from the technical report.

[Section 2.4.4](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/main/DeepSeek_V41_Tech_Report.pdf) describes introducing QAT for compressed main KV in post-training. In the [reference implementation](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/main/inference/model.py#L701-L761), all 512 coordinates after RoPE use E2M1 with one E4M3 scale per 16 channels and no second-level scale. Indexer queries and keys use an E8M0 scale per 32 channels. The sliding-window cache (SWA) stays in FP8.

The [authors report](https://arxiv.org/html/2609.19969v1#S2.SS4.SSS4) slightly better accuracy from rounding before RoPE. They chose to round after RoPE to save work during decoding. Ranking the options by accuracy alone can therefore miss the implementation the team actually used.

<figure id="fig-4">
<!-- chart -->
<figcaption>At width 16, the native offset ranked first in 3/4 main and 31/40 SWA layers. Excluding the 64 rotated channels reduced these to 0/4 and 2/40. This signature failed to separate the two formats.</figcaption>
</figure>

<details>
<summary>Checking the payload and the magnitude bound</summary>

Zero-based layers 2, 8, 14 and 20 produce compressed KV. Their ratios of 2, 2, 2 and 1 yield an average of 2.5 entries per input token over long spans. Each latent serves as both key and value and is counted once. A main entry needs 512/2 + 512/16 = 288 bytes, and an index key needs 128/2 + 128/32 = 68. Their contributions are 720 and 170 bytes. The global payload excludes SWA, padding, partial blocks and runtime metadata.

The largest absolute gain over the four RMSNorm tensors was 1.1171875. The normalized vector has L2 norm at most √512. Rotation preserves that norm. In exact arithmetic each coordinate therefore has magnitude at most 1.1171875 × √512 ≈ 25.28. The product of the format maxima is 6 × 448 = 2,688. This checks headroom against overflow. Rounding error and the actual training maximum remain unknown from this calculation.

The grouping proxy multiplies each row norm by the corresponding absolute normalization gain. It omits the inputs and pooling gate. The [December 14 revision](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214) also went from 4/4 to 0/4 on the main path. The releases may share training history.

</details>

<details>
<summary>Can reconstruction error distinguish the two 4-bit paths?</summary>

No. Choosing the smaller error would assign the main format to the index keys as well. Each of the four source layers received Gaussian inputs scaled by its own input RMSNorm. The trained projection and pooling gate produced 2,048 latents per source. The index key came from the latent before rotation. A matching SWA vector came from the first position in each group. Each column below applies a candidate rounding rule after rotation to those same vectors.

| Relative squared error | E4M3 per 16 | E4M3 per 32 | E8M0 per 32 |
|---|---:|---:|---:|
| Main KV | 0.904% | 1.033% | 1.380% |
| Index key | 0.898% | 1.034% | 1.439% |
| SWA under 4-bit rounding | 0.904% | 1.033% | 1.383% |

The error is the sum of squared changes divided by signal energy, averaged across the four sources. At fixed width 32, E4M3 gave less error than E8M0 on the index keys in 16/16 comparisons across two releases, two input distributions and four layers. The second input used independent random signs. Excluding the rotary tail kept the same ordering.

Both formats use E2M1 values. The scale adds 0.50 bit per value at width 16 and 0.25 at width 32. The [reference kernel](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/main/inference/kernel.py#L128-L201) uses power-of-two scales for the indexer. Its hardware requirements differ from those of a storage-only format. The probe uses synthetic inputs and FP32 arithmetic between storage operations. It measures local error and leaves retrieval accuracy and text loss open.

</details>

### [Answered] Does locating 13 Muse layers detect QAT?

Key weights from the BF16 parent alone located all 13. This pattern coincided with the choice of rotary position embedding. A separate code-change test also worked on the parent with only Gaussian noise added.

[Muse Glimmer 1.5](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-NVFP4) has one global layer per block of four. Only the three local layers use RoPE. For each layer, compare log row norms of K at positions 64 channels apart out of 128. Pick the least similar of the four layers.

<figure id="fig-5">
<!-- chart -->
<figcaption>Mean similarity across three local layers minus the global score. Parent K found 13/13 and V found 4/13. Both freshly rounded models and both distilled releases also reached 13/13 with K.</figcaption>
</figure>

Fix the scales and offsets stored in the INT4 export. Nearest rounding of the BF16 parent on this grid differed in 1.495% of 177,209,344 K and V elements. This rules out that particular conversion. Other PTQ methods can also change the nearest codes.

<figure id="fig-6">
<!-- chart -->
<figcaption>Picking the layer with the lowest code disagreement found 11/13 in the export and 12/13 with noise alone. Weighting each gap by the quantization step reduced the counts to 5/13 and 2/13.</figcaption>
</figure>

<details>
<summary>Three checks on alternative explanations</summary>

Pair similarity is one minus the original mean squared gap divided by the mean over all 64 circular pairings. An adjacent pairing also found 13/13 with K, leaving the exact rotation order ambiguous.

A wider quantization interval can reduce code changes at a fixed perturbation size. The noise control used standard deviation 0.00005. After weighting gaps by the step, compare the log global-to-local ratios for K and V against those for Q, the attention gate and output projection. The difference of log ratios was −0.0011 with interval −0.0336 to 0.0336. This correction cannot reconstruct the actual latent updates.

The corresponding fixed-grid disagreement for NVFP4 was 2.323%. The INT4 vision encoder used calibrated PTQ but had 0.534% disagreement in K. Its first layer alone reached 2.64%, exceeding 1.08% in the first text key projection. Input normalization weights changed in all 52 text layers and matched in all 50 vision layers in the INT4 comparison. The modules also differ in architecture and training history.

</details>

### [Answered] Does a KV-trained model work best at its training setting?

KV1 reduced the extra loss from its 2-bit cache by 71% relative to its parent. Higher cache precision still gave lower loss. Choosing the best-performing setting missed both the training bit width and the number of initial tokens kept precise.

The smaller [KV1-1.2B](https://huggingface.co/klein-ml/KV1-1.2B) and its parent [LFM2.5-1.2B-Instruct](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct) help isolate the quantization target. KV1 kept BF16 weights and used cache-only quantization during distillation. A Hadamard transform followed RoPE. Each head stored its 64 values on four levels and kept the first four tokens in high precision.

<figure id="fig-7">
<!-- chart -->
<figcaption>On 16 windows of 256 tokens, going from high precision to 2 bits raised perplexity from 32.92 to 50.55 for the parent and from 35.67 to 40.33 for KV1. The 3-bit and 4-bit tests kept the same transform.</figcaption>
</figure>

At 2 bits the NLL penalty was 0.4289 nat/token for the parent and 0.1227 for KV1. The difference was 0.3062 nat/token with interval 0.2533 to 0.3645. The penalty fell in all 16 windows. With both caches kept precise, KV1 had 0.0802 higher NLL.

<figure id="fig-8">
<!-- chart -->
<figcaption>At 2 bits vary only the number of initial tokens kept precise. KV1 reached 40.33 with four and 39.31 with 16. Preserving more tokens also uses more memory.</figcaption>
</figure>

<details>
<summary>Can the rotation be recovered by working backward through rounding?</summary>

Compare the dispersion of K and V channel magnitudes after the transform at the six attention layers. Among 1,024 candidates including random sign variants, the published Hadamard basis ranked 474th for student K and 451st for student V. This test used no inputs.

A different set of 16 windows of 128 tokens supplied a local reconstruction loss on the original attention output. Treat the derivative of rounding as one and measure the cosine between the negative gradient and the observed displacement of the weights. The true basis ranked 27th of 32. This local objective can capture only part of the next-token KL and normalized layer error used to train KV1.

We then repeated the search using only the parent for the forward pass. Insert each candidate cache, compute the KL from the high-precision parent, then add 0.5 times the normalized squared error averaged across all 16 block outputs. Round K and V in the forward pass. Pass the gradient through rounding unchanged. Backpropagate through the entire decoder.

For this score the only student observations were the K and V weights. Compare their displacement from the parent with the direction that reduces the loss. Average the cosines equally over K and V, six layers and input windows. The documented transform ranked first of 32 when we pooled the 16 windows. Its cosine of 0.002476 exceeded second place by only 0.000009. It ranked sixth and seventh on the two halves and won in just 18.89% of 20,000 resamples. Seeing this first-place result prompted a separate test on fresh windows.

That ranking did not replicate. We fixed the 32 candidates and the calculation and scored 64 fresh windows of 128 tokens outside the previous spans. The documented transform ranked **14th of 32**. Its cosine was 0.002243 against 0.002439 for the winner. In four consecutive groups of 16 windows it ranked seventh, twentieth, twenty-ninth and third. It won in 1.44% of 20,000 paired window resamples with reranking.

Adding 32 further sign variants put the documented transform 37th of 64. Holding the transform fixed, four levels ranked second of five level counts and four initial tokens ranked second of eight prefix lengths. The exact rule ranked 39th among all 76 candidates. That list covers only a subset of the possible combinations.

The published run used 750 million tokens at 32K context, ramped the quantizer over 100 updates and used AdamW with peak learning rate 0.00002. Here each token's hidden error is normalized by its teacher's squared norm. This approximation at initialization lacks the actual prompts, accumulated optimizer state and intermediate weights.

Following the reference, the minimum and step were rounded to FP16 before computing codes. Including both costs 2.5 bits per value. The high-precision setting and the initial tokens skipped the extra 2-bit rounding. Numerical results can differ from a device running FP16. On an independent 48-token check, both models matched the Transformers top prediction at all 48 positions.

</details>

Using the direction of the weight change to search for the training transform also proved sensitive to the input. The true transform fell from first to fourteenth among the same 32 choices on fresh text.

<!-- graphic: gradient-en -->

### [Answered] Do Glimmer's two distilled models benefit from matching the cache format?

Choosing the lower average loss of two caches assigned INT4 to both distilled models, missing the NVFP4 recipe. A comparison against matching PTQ controls also failed to show a benefit of matching the training format.

The two [Glimmer 1.5 30B releases](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-NVFP4) used quantization-aware distillation (QAD). Distillation lets the student learn from teacher predictions while experiencing low precision during its forward pass. Here the treatment included the weights, activations and KV cache together. From the BF16 reference we made two additional PTQ models with corresponding weight and activation formats. We ran all 52 text layers on the same 16 windows of 256 tokens.

| Training specification | Weights | Activations | KV on 13 global layers |
|---|---|---|---|
| [INT4](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-INT4/blob/main/qat_quantization_spec.json) | INT4 per 256 | INT8 per token | Affine INT4 per 32 |
| [NVFP4](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-NVFP4/blob/main/qat_quantization_spec.json) | NVFP4 per 16 | Dynamic NVFP4 in the MLP | E2M1 per 16, E4M3 scale |

Both specifications round K after normalization and V after projection. The other 39 layers keep BF16 KV. The NVFP4 serving package leaves the KV setting empty by default. The training specification explicitly describes how to enable it.

<figure id="fig-9">
<!-- chart -->
<figcaption>Each INT4 model supplies its own high-precision-cache reference for the NLL penalty.</figcaption>
</figure>

With the specified INT4 cache, perplexity was 11.715 for PTQ and 11.313 for QAD. Keeping the cache in high precision gave 11.644 and 11.365 respectively. The original model with a high-precision cache scored 10.759.

Under the same INT4 cache, QAD lowered NLL relative to PTQ by 0.0349 nat per token with an interval of 0.0184 to 0.0525. The advantage was still 0.0242 nat with a high-precision cache. The extra 0.0106 nat under INT4 had an interval of −0.0064 to 0.0266. Weight and activation training also contribute to this comparison.

Shifting groups by 16 coordinates increased NLL by 0.0036 nat for PTQ and decreased it by 0.0035 for QAD. The prespecified test asked whether leaving the native boundary hurt QAD more than PTQ. That difference was −0.0071 nat with an interval of −0.0211 to 0.0081. Against a control replacing only the global K and V weights in the distilled model with PTQ of the parent, the interval was −0.0116 to 0.0087. These comparisons offered little evidence for choosing the true boundary.

<figure id="fig-10">
<!-- chart -->
<figcaption>Subtract the INT4-cache KL from the FP4-cache KL against the same BF16 reference. Positive values favor INT4.</figcaption>
</figure>

Next we switched just the KV cache between INT4 and NVFP4 within each model. The table subtracts NLL under the INT4 cache from NLL under the NVFP4 cache. Positive values favor INT4. Recovering both published formats requires a positive first row and a negative second row.

| Weights and activations | INT4 cache perplexity | NVFP4 cache perplexity | NLL difference and 95% interval (nat) |
|---|---:|---:|---:|
| INT4 QAD | 11.313 | 11.357 | +0.0039 [−0.0053, +0.0133] |
| NVFP4 QAD | 11.135 | 11.164 | +0.0026 [−0.0069, +0.0123] |
| INT4 PTQ | 11.715 | 11.814 | +0.0085 [−0.0061, +0.0215] |
| NVFP4 PTQ | 11.214 | 11.249 | +0.0032 [−0.0074, +0.0135] |

Subtracting the second row's NLL difference from the first gives +0.0013 nat. The corresponding contrast for the two untrained PTQ controls was +0.0053. Subtracting that control gave a **format matching effect** of −0.0040 nat with an interval of −0.0247 to 0.0162. Repeating the calculation on KL from the BF16 teacher gave −0.0086 nat with an interval of −0.0158 to −0.0024. Its direction ran counter to the predicted benefit of matching.

We also increased the INT4 group size from 32 to 64 to match overhead at 4.5 bits per coordinate. Now both distilled models had lower mean loss with their own format. Both PTQ controls did too. The adjusted NLL contrast was −0.0070 nat with an interval of −0.0286 to 0.0156. The number of correct guesses changed without gaining evidence for QAT.

<details>
<summary>Cache budgets and implementation</summary>

Each token and each head has its own groups. For INT4, store the range of 32 values divided by 15 and the minimum divided by that step as two FP16 numbers. The offset may be fractional. Four code bits plus the step and offset cost 5 bits per coordinate. NVFP4 adds one 8-bit scale per 16 values for 4.5 bits per coordinate, with the global scale fixed to 1. Grouping 64 values under INT4 also costs 4.5 bits per coordinate.

The primary K order interleaved coordinates from the two halves of a head. The exact training order is uncertain, so we also tested K in the order supplied in the file. V stayed in its original order. Reversing only within groups and undoing the reversal gave exact matches in the two checked layers.

The INT4 model rounded activations using the maximum absolute value per token. For the NVFP4 model we used token-dynamic activation scales in the MLP per the training specification, without an extra 4-bit activation quantizer in attention or at the output head. Serving with static activation scales can differ. Cache inputs and outputs were rounded to BF16 while matrix products and residuals used FP32.

</details>

<details>
<summary>Can the exported K and V codes reveal the cache rule locally?</summary>

Keep the exported scales and offsets for K and V weights and reassign the codes to the nearest values for the parent. Use the original teacher inputs. Measure the increase in relative squared error against the BF16 teacher K and V due to rounding each cache. Measure how much this penalty falls when replacing the nearest codes with the released codes.

Subtract the improvement under the NVFP4 cache from the improvement under INT4. Subtract this difference in the NVFP4 release from that in the INT4 release. On the global layers the result was 0.00000362, with interval −0.00002807 to 0.00003588 across 13 depth groups. Subtracting the analogous statistic for the preceding local layers gave −0.00000738 with interval −0.00005065 to 0.00003057. Both intervals include zero.

</details>

### [Answered] What changes when KV and state are rounded separately in Qwen4?

Across all 40 Qwen4 layers, per-token INT4 recurrent state caused a larger loss than NVFP4 KV alone. The difference at 1,024 tokens was 0.1683 nat per token. This comparison leaves state training history unresolved.

[The vLLM team](https://vllm.ai/blog/2026-12-04-qwen4-35b-a3b) reports that Qwen4 was trained for NVFP4 KV. The [serving recipe](https://github.com/vllm-project/vllm/blob/main/recipes/models/Qwen/Qwen4-35B-A3B.yaml) specifies NVFP4 for Qwen Sparse Attention (QSA) KV and FP8 for its indexer. The [upstream question](https://github.com/QwenLM/Qwen4/issues/18) did not establish the details of training. The claim concerns the ten QSA layers. State exposure in the 30 GDN layers is unknown. Both [Qwen4](https://huggingface.co/Qwen/Qwen4-35B-A3B/blob/main/config.json) and [Qwen3.8](https://huggingface.co/Qwen/Qwen3.8-2.4T-A95B/blob/main/config.json) configure FP32 recurrent state. This field does not indicate whether training included state rounding.

We held all weights fixed while varying QSA KV and GDN state separately. The reference used BF16 KV and FP32 state. Following the [QSA kernel](https://github.com/vllm-project/vllm/blob/34983c8c8381b2ed5aa1a97c1541876edcc0fbfb/vllm/models/qwen4_exp/nvidia/ops/qsa_nvfp4.py#L28-L116), groups of 16 values in K after RoPE and V after projection received E2M1 codes with E4M3 scales and no additional global scale.

Over 16 windows of 256 tokens, storing state as INT4 every token raised NLL by 0.0410 nats more than changing only the KV cache to NVFP4. The interval on the difference was 0.0067 to 0.0711. Even with the same INT4 state format, write frequency mattered.

| Storage intervention | Perplexity | NLL change per token and 95% interval (nats) | KL from reference (nats) |
|---|---:|---:|---:|
| High-precision reference | 11.921 | 0 | 0 |
| NVFP4 KV | 11.975 | +0.0045 [−0.0098, +0.0199] | 0.0453 |
| INT4 state every token | 12.477 | +0.0455 [+0.0154, +0.0745] | 0.1892 |
| INT4 state every 64 tokens | 11.959 | +0.0032 [−0.0066, +0.0136] | 0.0340 |
| FP4 state every token | 12.387 | +0.0383 [+0.0140, +0.0628] | 0.2320 |
| NVFP4 KV and INT4 state every token | 12.499 | +0.0473 [+0.0235, +0.0723] | 0.1985 |

INT4 state used groups of 64 along the K axis. Rounding every 64 tokens instead of every token reduced NLL by 0.0424 nats on average. The reduction occurred in 13 of 16 windows, with interval 0.0097 to 0.0730. The first 64 tokens matched the high-precision loss exactly. This condition keeps the state in FP32 between writes. Retaining or reconstructing intermediate states would cost extra during deployment.

The next-token distributions also changed. For per-token INT4 state the mean KL was 0.123 in the first 64 tokens and 0.236 in the last 64. With only NVFP4 KV these values were 0.053 and 0.038. In the last layer, the fraction of eight selected experts shared with the reference was 85.01% for INT4 state every token, 94.44% for INT4 state every 64 tokens and 92.76% for NVFP4 KV.

<figure id="fig-11">
<!-- chart -->
<figcaption>Change only the cache over 16 windows of 256 tokens with the state in FP32.</figcaption>
</figure>

Moving the NVFP4 KV boundary by 8 shifted NLL by −0.0010 nats, with interval −0.0123 to 0.0105. Rounding K before RoPE moved it by +0.0001 nats, with interval −0.0090 to 0.0088. These comparisons gave little resolution on exact boundaries and placement. Affine INT4 reduced KL by 0.0087 nats relative to NVFP4, but storing two FP16 numbers per 16 values costs 6 bits per coordinate. NVFP4 costs 4.5 bits.

<figure id="fig-12">
<!-- chart -->
<figcaption>Compare cache rounding, state rounding and both over eight windows of 1,024 tokens.</figcaption>
</figure>

Over eight windows of 1,024 tokens, high-precision perplexity was 9.171. It was 9.184 with NVFP4 KV alone, 10.867 with per-token INT4 state alone and 10.865 with both. The respective increases in NLL were 0.0014, 0.1697 and 0.1695 nat per token. Storing INT4 state every 64 tokens gave a perplexity of 9.231. It reduced NLL relative to writing at every token in all eight windows, by 0.1632 nat on average with an interval of 0.1411 to 0.1836.

Compare the first and last 256 tokens within each window. With per-token state rounding the mean KL from the reference rose from 0.182 to 0.539. With KV rounding alone it fell from 0.041 to 0.021. Each direction held in all eight windows. State writes every 64 tokens gave 0.035 and 0.039. The text and position also differ, so we cannot assign the whole change to accumulated error.

<figure id="fig-13">
<!-- chart -->
<figcaption>Relative change in normalized mean squared error of the next gated output after rounding one state with a half-group shift.</figcaption>
</figure>

We also tested whether the 32-channel boundary in the K projection affected state storage. At layers 0, 5, 13, 21, 29 and 37, we rounded high-precision states once after reading 32, 64, 128 or 192 tokens. Each row shared scales across groups of 32 along the K axis. The next token's Q, K, V and gates were held fixed.

| State format | Native state error | State error change under a 16-channel shift | Next gated error change and 95% interval |
|---|---:|---:|---:|
| Symmetric INT4 | 1.780% | +1.22% | −1.42% [−3.13, +0.18] |
| E2M1, E4M3 scale | 1.345% | +0.35% | −0.34% [−1.09, +0.44] |
| E2M1, power-of-two scale | 2.003% | +0.77% | −1.08% [−2.16, −0.007] |

All three formats gave smaller state errors at the native boundary. The direction reversed for the next gated output, with the first two intervals including zero. That output depends on the direction read by the query and on what the next write erases.

Next we rounded state at every token in all 30 GDN layers with the same three formats. On 16 windows of 256 tokens we compared a 16-coordinate shift against the original boundary. The power-of-two scale was rounded up to avoid saturating the largest magnitude in each group.

| One scale per 32 K coordinates | Native perplexity | Change in NLL after shifting and 95% interval (nat) |
|---|---:|---:|
| Symmetric INT4 | 12.215 | −0.0062 [−0.0273, +0.0135] |
| E2M1, E4M3 scale | 12.386 | +0.0079 [−0.0102, +0.0262] |
| E2M1, power-of-two scale | 12.376 | −0.0087 [−0.0276, +0.0123] |

All three intervals included zero. In the random permutation control with E4M3 scales, KL fell by 0.0137 nat relative to the original order while NLL rose by 0.0081 nat. No single error measure here established the training purpose of that 32-channel boundary.

<details>
<summary>Which parts of the computation ran?</summary>

We reran the high-precision reference on the same 4,096 targets in two batches with different sets of policies. All top predictions matched. Absolute per-token NLL discrepancies averaged 0.000265 nat with a maximum of 0.1976. They exceeded 0.01 at 18 positions. Each reported comparison pairs policies within a run.

The replay used all 40 text blocks, n-gram embeddings, expert routing and the full vocabulary. The official vocabulary and compatibility tokenizer gave identical tokens on this corpus. We read the regular expression constant without executing checkpoint Python. The 256- and 1,024-token tests use different spans, so both context length and content can affect the comparison.

Both lengths fall inside the indexer's budget of 2,048 keys. Each query attended to every causal key. We compared QSA output with Transformers on 32 tokens. At 1,024 tokens we verified that its indexer mask admitted the current and all earlier tokens. These tests exclude low-precision index search, selection errors over longer contexts and speculative decoding. In a 32-token check, reversing and undoing the order inside each group gave identical results at all 40 layers.

For a perturbation E of the current state matrix, the next read can be evaluated exactly at fixed next-token inputs. With next key k, query q, decay g and update rate β, its change before gating is g E (q − β k (kᵀq)). We applied the actual normalization and gate to measure the resulting output error. The full decoder runs separately measure repeated rounding and propagation through other layers.

</details>

<details>
<summary>Do the deployed groups minimize local attention error?</summary>

We froze all inputs to the ten QSA layers from the reference pass. We shifted the groups by 0 to 15 channels within a head, rounded and undid the shift. For K and V rounded together, the deployed order ranked last of 16 on mean relative squared error of the gated output, and last in each half of the sample. It ranked ninth for K alone and last for V alone.

With both rounded, the original offset gave 0.5873% error, offset 8 gave 0.5676% and the lowest, offset 12, gave 0.5659%. Across the ten layers the original offset beat offset 8 in six. The interval on the difference for offset 8 minus original went from −0.0739 to +0.0213 percentage points when resampling layers and text windows. The rank is descriptive. It gives little assurance about how the model was trained.

</details>

We also constructed histories with known answers in copies of Qwen4's QSA layers 3, 19 and 39. The models differed in the cache used during learning. We introduced a shared weight perturbation in Q and its gate, then learned only K and V row gains for 32 updates. After multiplying the original rows by the gains and saving BF16 tensors, we discarded the gains. Four features remained for classification, the mean and standard deviation of log row norms for K and for V.

| Choice between two specified histories | Correct |
|---|---:|
| BF16 training followed by cache PTQ or NVFP4 during training | 44/48 |
| Round K only or V only | 48/48 |
| NVFP4 or affine INT4 | 46/48 |
| Round K before or after RoPE | 23/48 |
| Original boundary or shift by 8 | 26/48 |
| NVFP4 throughout 32 updates or only the final 16 | 27/48 |

The first comparison had one false positive and three false negatives for QAT. Given all eight candidates together, the classifier got 80 of 192 right. Providing the parent and comparing per-row changes in K and V by cosine gave 75 correct. The three depths reuse the same eight text streams.

<!-- graphic: qsa-en -->

<details>
<summary>How were the labels made? Did QAT reduce output error?</summary>

The original high-precision path supplied the input to each layer. Among 16 windows of 256 tokens each, eight were for target models, four for examples of each rule and four for evaluating outputs. We reset attention every 64 tokens while retaining RoPE positions, shuffling the four chunks over eight passes. Freezing the joint Q and gate projection at INT4 per 128 gave the high-precision cache condition a nonzero error to learn from. We trained 512 gains before normalization on K and 512 on V.

The target was the original gated output before the output projection. The objective divided squared error by the original signal energy. We used an identity derivative through cache storage and Adam with learning rate 0.01 and decay rates 0.9 and 0.98. Only the four separate examples per candidate went into standardization and computing class means. At updates 8 and 16 the delayed treatment was byte-identical to high precision.

All models were evaluated with NVFP4 KV. Relative mean squared output error at layer 3 was 0.739% for cache PTQ and 0.812% for QAT. The corresponding values were 0.364% and 0.386% at layer 19, then 0.613% and 0.618% at layer 39. QAT had higher mean error at all three depths. Subtracting each model's own high-precision error first gave a different picture. The **additional cache penalty** fell by 0.017 and 0.039 percentage points at layers 19 and 39. Recognizing a history and measuring its benefit are different questions.

</details>

### [Answered] Can a single BF16 convolution identify the state training rule?

A detector separated state PTQ from per-token INT4 QAT on 16 of 16 controlled first-layer histories in Qwen4. For five training rules, accuracy ranged from 9 to 39 out of 40 as the number of updates changed. This test concerns the histories constructed here.

I used the first released GDN layer as a teacher. Each copy had a fixed INT4 QKV projection in groups of 128. All five settings trained to compensate for this weight error. The baseline kept the state at high precision during training and rounded it at inference. The other students saw one of four treatments in training. These were per-token INT4, INT4 every 16 tokens, per-token FP4 and per-token uniform noise.

The only free parameters were 8,192 positive row multipliers in the depthwise convolution. At export I multiplied each row's four coefficients by its learned gain, rounded to BF16 and discarded the gains. All five settings had identical parameter names, shapes and dtypes.

<figure id="fig-14">
<!-- chart -->
<figcaption>The detector fitted at update 32 was tested at updates 8, 16 and 32 on held-out training streams. The five-way test used 40 histories and each pairwise comparison used 16.</figcaption>
</figure>

Without the original file, the detector saw the mean and standard deviation of log row norms for Q, K and V. Those six values identified 39 of 40 histories at 32 updates. One model that rounded every 16 tokens was classified as high precision. At eight updates, even the pairwise comparison of INT4 with noise gave just 8 of 16.

With every model deployed under per-token INT4 state rounding, normalized gated-output MSE was 1.877% before training, 1.777% after the baseline and 0.785% after per-token INT4 QAT. The difference between the latter two was 0.992 percentage points with interval 0.805 to 1.185.

<!-- graphic: matrix-en -->

<details>
<summary>Training data and operation order</summary>

Pair the 16 windows of 256 tokens into eight streams. Each stream supplied eight chunks of 64 tokens. Reset convolution and state at each chunk, shuffle and repeat for four epochs. Adam used a learning rate of 0.01 and decays of 0.9 and 0.98. The loss divided the sum of squared errors in the gated output by the teacher output energy.

The matrix has value rows and key columns. Decay the state and correct its prediction at K toward the new V. Read the current output with Q, then round the state passed to the next token. For INT4, divide the largest magnitude within each group of 64 along K by seven to form an FP16 step. Store codes from −7 to 7. FP4 used E2M1 with one E4M3 scale per 16. Noise was uniform within half the current INT4 step on either side of zero. Backpropagation used the identity derivative through storage.

All conditions and checkpoints from the test stream were excluded. Standardize on the other seven streams at update 32 and pick the nearest class center. Eight disjoint evaluation windows supplied their first 64 tokens for the output test. The error intervals resample training streams and evaluation windows separately. Snapshots from the same stream are related.

</details>

Given the original model, one can simulate each candidate procedure. Subtract the original log norm of each convolution row from the new log norm. Repeat for candidates trained for 32 updates on separate text. Choose the largest cosine similarity between these vectors of 8,192 changes.

<figure id="fig-15">
<!-- chart -->
<figcaption>Keeping the first 40 targets fixed and expanding the menu from five to 21 reduced correct answers at update 32 from 40 to 33. All seven errors came from stores every 16 tokens. Six went to every eight tokens and one to every four.</figcaption>
</figure>

<!-- graphic: recipe-en -->

When I removed the true FP4 group size of 16, all eight cases went to group size 32. Using a low maximum cosine to flag a missing rule gave an AUROC of 0.25 for those eight versus the remaining 32. The score alone gave little warning that the answer was absent.

Next we trained all 21 rules on eight streams each so every answer was equally common. At 32 updates, one reference model per rule trained on separate text gave 147 of 168 exact matches. All 168 landed in the right family among high precision, noise, integer and FP4. Of the 21 errors, 20 concerned write frequency and one concerned group size.

<!-- graphic: bank-en -->

Four reference models per rule gave 164 correct. Two models writing every 16 tokens were assigned to eight, and two writing every eight went to four. Removing one rule at a time gave a mean AUROC of 0.670 for detecting its absence. It was 0.534 for per-token INT4 and 0.291 for FP4 with groups of 16.

<details>
<summary>The 21 rules and an indistinguishable write interval</summary>

The candidates covered unrounded FP32 state, uniform noise, integer and FP4 storage. The integer reference used symmetric INT4, sharing a scale over 64 K coordinates. Alternatives used 3 or 5 bits, groups of 8, 16, 32 or 128, grouping on the V axis, or writing every 2, 4, 8, 16 or 32 tokens. Two more stored the state before the current read or propagated gradients through the group's maximum magnitude when computing the scale. FP4 used E2M1 codes and E4M3 scales over 16, 32 or 64 K coordinates or 16 V coordinates. Most alternatives varied a single factor.

The target set used all 21 conditions on the same eight training streams as before. To form four separate reference models for each candidate, we used eight other 256-token windows. The first reference used the first 64 tokens in each window, the second used the next 64, and so on. References can share documents. We averaged the row displacement vectors for each candidate before taking the cosine.

A store after every 64th read was excluded. At the end of a 64-token chunk, the rounded state is reset before another read can contribute to the loss. On a fixed input all 262,144 components of the first 64 outputs matched FP32 exactly. In this setup the state itself carries no extra loss, so the gradients also coincide.

At a known 32 updates, Euclidean distance to the four-reference mean gave 141/168 using the six statistics without a parent and 168/168 using the 8,192 changes from the parent.

If the number of updates is also unknown, 8, 16 and 32 updates paired with 21 rules give 63 candidates. Cosine to the four-reference mean recovered both fields in 484 of 504 snapshots. An exploratory distance calculation normalized each change vector to unit length and estimated the squared length of the center by the mean inner product between distinct reference pairs. It recovered both fields in 503 cases. These 504 snapshots came from three points on the same 168 trajectories. We knew the initialization, learning rate and trainable parameters.

</details>

<details>
<summary>What if the learning rate or trainable parameters change?</summary>

Keep the original detectors fixed and change the training setup for the five target conditions. Each entry counts exact matches out of 40 after 32 updates. The detector with six statistics left out one stream at a time. Cosine matching reused the four original reference models per candidate.

| Change to the target | Six statistics, 5 rules | Direction, 5 rules | Direction, 21 rules |
|---|---:|---:|---:|
| Original setup | 39 | 40 | 38 |
| Gain learning rate 0.01 → 0.003 | 12 | 40 | 36 |
| Frozen QKV weight group 128 → 64 | 37 | 40 | 31 |
| Train all four taps independently in each row | 8 | 40 | 38 |

Direct tap training also reduced the learning rate to 0.00025, changing two factors together. Here the detector using six statistics labeled all 40 models as per-token INT4. Displacement directions still separated the five rules. Getting the right storage rule under an incorrect training assumption is possible. The match alone cannot establish which parameters actually moved during training.

</details>

<details>
<summary>Should we apply this classifier to a public derivative?</summary>

A weight comparison can exclude one mechanism before ranking any candidates. Suppose the four coefficients in a row were multiplied by one positive gain, then rounded to BF16. Midpoints between the result and neighboring BF16 values bound the range of possible gains for each original coefficient. We widened each interval to allow for FP32 rounding in the multiplication. If the four intervals have no overlap or a sign reverses, a single folded row gain cannot explain the change.

All 120 controlled convolution snapshots passed. In [Tiiny's Qwen4 derivative](https://huggingface.co/Tiiny/Qwen4-35B-A3B-Q4_0-QAT), 4,936 of 8,192 first-layer rows violated the condition. Every one of the 30 GDN layers had violations, totaling 164,225 of 245,760 rows. The tool withholds a ranking in that case. Other state training methods remain possible. Unchanged rows pass with a gain of 1, so passing alone does not establish a history.

</details>

### [Answered] Does the detector transfer to other layers and other models?

On five other layers, a detector trained on layer zero correctly separated state PTQ from per-token INT4 QAT in all 80 cases. It distinguished per-token INT4 from FP4 in only 42 of 80.

Here we froze the convolution and trained a separate adapter. Channel log gains on Q, K and V plus three decay and update parameters per head gave 8,288 values per layer. The same five conditions with 32 updates each produced 240 adapters across six layers. The detector used only the mean and standard deviation of each of the six arrays, giving 12 numbers. Training was local to the gated output of each layer with no gradients through other layers.

<figure id="fig-16">
<!-- chart -->
<figcaption>Each layer uses eight streams and five settings. A detector transferred from layer zero also excludes the test stream at its source.</figcaption>
</figure>

On the same 200 cases outside layer zero, the five-way detector fitted within each layer got 198 correct. The detector from layer zero got 140. It called 27 of the 40 FP4 adapters per-token INT4. Transfer using only the overall norm gave 111 correct. Removing this magnitude before computing the 12 statistics gave 97.

The easy binary distinction came with a behavioral difference. Evaluated under per-token INT4 state, the adapters trained with INT4 rounding reduced gated-output error relative to state PTQ in all six layers. In layer 13 the relative MSE fell from 10.103% to 7.451%. In layer zero it fell from 1.869% to 0.785%. These changes measure reproduction of one layer's output at fixed inputs.

<details>
<summary>Can a long-context adapter reveal its reset interval or bits per head?</summary>

A separate study supplied completed [Qwen3.5-0.8B-Base](https://huggingface.co/Qwen/Qwen3.5-0.8B-Base) and [Raon-1-nano](https://huggingface.co/KRAFTON/Raon-1-nano) adapters. All four settings used state QAT for 128 updates of 512 tokens. Training reset the state every 512, 4,096 or 16,384 tokens. A fourth setting used the longest interval and refreshed from a high-precision copy every 512 tokens. These four-way comparisons have no PTQ examples.

Each adapter has 111,456 parameters across 18 layers of 16 heads. We used the means and standard deviations of Q, K, V and three gate-related arrays. Leaving out one training stream at a time gave 20/20 on Qwen3.5 and 12/12 on Raon. Transferring from Qwen3.5 to Raon gave 3/12 and the reverse gave 5/20. We chose the features after inspecting both families.

Eight further Raon adapters finished later and remained separate. Calibration on the first 12 Raon examples gave eight correct. Calibration on the 20 Qwen3.5 examples gave two.

Each head used groups of 64 state coordinates with 2, 3, 4, 5, 6 or 8 bits. Leaving out both a layer and a training stream on Qwen3.5 gave 25.78% accuracy for the bit count, versus 25.69% for the most common label. Mean absolute error was 1.62 bits, compared with 1.25 for always predicting 4. The adapters in a family all share one allocation map.

</details>

### [Answered] Could a merge inherit signs of weight QAT?

With the Qwen4 parent and its BF16 derivative, the true weight rounding rule ranked first among 11 candidates. It also ranked first in a merge made without further training. Identifying when a rule was used requires more evidence.

[Tiiny](https://huggingface.co/Tiiny/Qwen4-35B-A3B-Q4_0-QAT) distilled the original model into a student for 100 on-policy steps. The forward pass rounded weights to Q4_0. The release contains BF16 weights. [ThinkingCap](https://huggingface.co/bottlecapai/ThinkingCap-Qwen4-35B-A3B) also started from Qwen4. The [combined release](https://huggingface.co/Tiiny/ThinkingCap-Qwen4-35B-A3B-Q4_0-QAT) merged those two derivatives without further training.

For parent weights B, a candidate quantizer Q leaves a residual B − Q(B). Did the weights move in a direction that compensates for it? I took the cosine of the change F − B to a derivative F with B − Q(B). With a unit derivative through rounding, the second vector points down the initial squared error of reconstructing the parent. The actual training loss matched output distributions.

<figure id="fig-17">
<!-- chart -->
<figcaption>Moving the input-channel boundary in the first sample of 28,835,840 coordinates. Tiiny peaks at the true offset with a cosine of 0.00585 among 32 offsets. At offset 16 it falls to 0.00314. The change from ThinkingCap to the merge had mean cosine 0.99949 with the change from Qwen4 to Tiiny.</figcaption>
</figure>

I repeated the comparison on all 495,452,160 coordinates in the withheld rows. Q4_0 ranked first separately for GDN Q, K and V and QSA K and V in Tiiny. The corresponding cosines at group sizes 16 and 64 were both 0.00374. The true boundary beat the half shift in all 10 QSA layers and 29 of 30 GDN layers. The two samples share a training history.

| BF16 derivative relative to the parent | Native | Offset 16 | 95% interval on difference | Q4_0 rank |
|---|---:|---:|---:|---:|
| Tiiny | 0.005712 | 0.002874 | 0.002014 to 0.003597 | 1/11 |
| ThinkingCap | −0.000021 | −0.000077 | −0.000094 to 0.000192 | 5/11 |
| Merge | 0.003975 | 0.001906 | 0.001429 to 0.002648 | 1/11 |

Could the score distinguish integers from floating point with the same group size? [The team's MXFP4 release](https://huggingface.co/Tiiny/Qwen4-35B-A3B-MXFP4-QAT) started from Qwen4 and ran 200 steps of distillation. We compared each derivative to the original with an expanded set of 20 rules. These scores use every row outside the initial sample.

| Derivative | Q4_0, groups of 32 | MXFP4, groups of 32 | Rank of documented rule |
|---|---:|---:|---:|
| Q4_0 training | 0.005712 | 0.001040 | 1/20 |
| MXFP4 training | 0.001689 | 0.004093 | 1/20 |

The MXFP4 score minus the Q4_0 score moved from −0.004672 to 0.002404. The change was 0.007076 with interval 0.005074 to 0.008968. All 40 layers moved in this direction. In the MXFP4 derivative alone, 38 layers favored MXFP4. The two runs may also differ in duration and data.

[GGML MXFP4](https://github.com/ggml-org/llama.cpp/blob/dc93509adb1c5a5dc9ab4907048b41d4df6f5691/ggml/src/ggml-quants.c#L311-L355) takes the group absolute maximum a, sets the scale to 2 raised to ⌊log₂ a⌋ − 2, and rounds to E2M1. At exact midpoints the smaller magnitude wins. That rule beat ties-to-even by 0.0000286. Restricting the test to V in QSA reversed the order. This finer distinction depended on the projections inspected.

Without a parent we can still count how many values cluster around rounding thresholds. The native boundary ranked fourth among 32 offsets for both Qwen4 and Tiiny in that test.

<figure id="fig-18">
<!-- chart -->
<figcaption>Excluding absolute maxima in each group of the first sample, the fraction within 0.05 steps of a half-integer at the native offset was 9.9659% in Qwen4 and 9.9679% in Tiiny.</figcaption>
</figure>

<details>
<summary>Can the smallest BF16 spacing help without the parent?</summary>

At each code switch, let A count the two closest BF16 numbers on each side and B the next two on each side. Compute (A − B) / (A + B) and subtract the same score with the groups shifted by half a block. We required the eight numbers on either side to lie in a single exponent range to keep the BF16 spacing fixed. We excluded neighborhoods that overlapped another switch or reached the group's maximum magnitude.

This exploratory test reused rows from the paired comparisons. We chose the highest score among Q4_0 and MXFP4 at widths 16, 32 and 64. On the initial sample the rule for the Q4_0 derivative was classified as MXFP4 at 64 and the MXFP4 derivative as Q4_0 at 64.

| Single checkpoint, remaining rows | Q4_0, groups of 32 | MXFP4, groups of 32 | Best of 6 |
|---|---:|---:|---|
| Original | 0.000281 | −0.000033 | Q4_0 32 |
| Q4_0 training | 0.000566 | −0.000132 | Q4_0 32 |
| MXFP4 training | 0.000301 | 0.000152 | Q4_0 32 |
| ThinkingCap | 0.000127 | −0.000076 | Q4_0 32 |
| Merge | 0.000543 | −0.000096 | Q4_0 32 |

The remaining rows gave the same answer for every checkpoint. With one number on either side against the next number, all five chose Q4_0 at 16. This statistic is unreliable for identifying the training rule of an unknown checkpoint.

</details>

<!-- graphic: export-en -->

<details>
<summary>What if only the final export changes?</summary>

On the same withheld rows I applied Q4_0 PTQ to both endpoints and decoded the weights. The displacement became Q(F) − Q(B). The reference residual stayed B − Q(B). In ThinkingCap the native advantage rose from 0.000056 to 0.022188. In Tiiny it rose from 0.002839 to 0.020353. The native boundary now won in all 40 layers of both models. Moving the export grid by 16 channels reversed the result in all 40 layers of each model.

Both vectors contain −Q(B). When the parent and derivative fall on opposite sides of a rounding threshold, the code change can align with the residual. In a separate check, directly rounding the parent once gave a change of Q(B) − B, with cosine exactly −1. The full training history of ThinkingCap is unknown. The intervention that moved the score here involved no training.

</details>

<details>
<summary>Can we learn finer details than the group size of 32?</summary>

Q4_0 takes the signed value of the largest absolute entry in 32 input channels, divides it by −8 and saves the scale d as FP16. It sets the code to floor(w/d + 8.5) clipped to 0–15. Subtract 8 and multiply by d to reconstruct. Keeping d in FP32 changed none of the 15,482,880 scales in the withheld rows. This comparison has no power to identify scale precision.

Choosing the higher code at a tie disagreed with nearest-even at 677,865 coordinates. The higher-code rule had an overall cosine advantage of 0.0000188. The simple residual beat an alternative differentiating the scale through the largest coordinate by 0.000112. Multiple updates and final BF16 rounding obscure which backward pass was used.

I sampled 128 output rows each from Q, K and V in GDN and K and V in QSA. All 2,048 input channels were included. All remaining rows went to the holdout. I averaged projections within each layer, then averaged the 40 layers. Intervals used ten consecutive blocks of four layers. Candidates included signed 4-bit groups of 8, 16, 32, 64 and 128, the same approach with 3, 5 and 8 bits, symmetric INT4, affine INT4 and FP4.

</details>

This score identifies a candidate rule for rounding **weights** along the input axis. It leaves open how the model stored K and V produced by those matrices or a recurrent state carried over time.

## Related work

- [Thakur and Khoury](https://arxiv.org/abs/2608.14929) test for shared ancestry from weights. We ask which quantizer intervened when the common parent is already given.
- [LLM-QAT by Liu and colleagues](https://arxiv.org/abs/2305.17888) uses model generations to distill low-precision weights, activations and KV jointly. Joint intervention makes individual effects harder to isolate.
- The [DeepSeek-V4 report](https://arxiv.org/abs/2606.19348) separates indexer quantization from the main KV cache. The main-cache extension in V4.1-Flash can then be examined separately.
- The [NVFP4 training specification for Muse Glimmer](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-NVFP4/blob/main/qat_quantization_spec.json) provides an example of a serving default that differs from the training quantizer.
- The [vLLM Qwen4 account](https://vllm.ai/blog/2026-12-04-qwen4-35b-a3b) describes NVFP4 KV training in QSA. Its [implementation](https://github.com/vllm-project/vllm/blob/34983c8c8381b2ed5aa1a97c1541876edcc0fbfb/vllm/models/qwen4_exp/nvidia/ops/qsa_nvfp4.py#L28-L116) supplies a check on the storage operation.
- [Shin](https://arxiv.org/abs/2611.38968) tests PTQ of the two memories together in earlier hybrid models. The comparison here holds the Qwen4 weights fixed and varies the two stores independently.
- [PACE](https://arxiv.org/abs/2610.29545) studies write frequency and scale direction. Both can change the result at one bit width and appear separately among the candidate histories.
- [DAMP](https://arxiv.org/abs/2608.27513) assigns higher precision based on error retention. Our head-level test asks how much of a mixed assignment is visible in small trained arrays.

A [follow-up on the Qwen4 release alone](/experiments/qwen4-state/) tests state training history without a parent–derivative comparison.

## Acknowledgements

Thanks to the model teams, Transformers, vLLM and WikiText contributors for the public weights, implementations and text. OpenAI Codex assisted with experiment design, computation and drafting. The earlier state-adapter study contributed only completed runs. Built with Muse Spark Open.
