---
layout: experiment
title: "Experiment template"
# subtitle: "Optional. Name the comparison in both languages."
date: 2026-12-19
categories: [tech]
listed: false
author: human
# Set takeaway in both editions only when every question has an answer.
# takeaway: "State the decision, the evidence and the condition that limits it."
---

<!-- Copy this file and tech.ko.md to _posts/tech/YYYY-MM-DD-slug.md and
     _posts/tech/YYYY-MM-DD-slug.ko.md. Update the title and date.
     Preview from the site root with the English file as the entry point:
     node templates/preview.mjs _posts/tech/YYYY-MM-DD-slug.md > preview.html
     Before sharing, remove author notes, example text and placeholder elements. -->

<details class="guide" open>
<summary>Using this draft</summary>

- Start with a decision and the observation that would change it. Name the operation or measurement in the title. A single open question is enough for a new record.
- Keep `listed: false` in the English file for a local draft. With `listed: true` the page stays out of Writing, but anyone with the link can read it.
- Write both editions from the same evidence. Keep the sample, units, uncertainty, figure IDs and links aligned. For a Korean link, put `?lang=ko` before the fragment.

</details>

[Which decision depends on this result? Give one input for which the expected outcome is easy to predict. What happened instead?]

<div class="sample-cover" style="aspect-ratio:auto">[Optional opening figure · show the baseline and the changed result at rest.]</div>

<details class="guide">
<summary>Choosing a figure</summary>

[Editable examples and palette](/experiments/template/)

- Give each figure one question. Align the same input across methods. Label the operation where the two paths diverge. Use one scale for comparable quantities.
- On white, use ink `#131215` for text and the reference, gray `#CBCBCC` for context and site blue `#29549B` for the change. Use `var(--fig-ink)`, `var(--fig-gray)` and `var(--fig-accent)`. Add a fourth color only for a second distinction that needs it. Pair color with a marker or line style.
- Use 3D when depth carries information. Show a 2D slice for precise readings. Keep the opening figure still unless a reader needs to track a quantity through time. For playback, fix the camera and scale, retain a reference and offer pause and replay.
- Keep the finding visible before interaction. Put input changes and raw rows behind the figure. Verify the phone layout, grayscale, the downloaded file and a language switch on the same selection.

</details>

## Setup

[Link the baseline and the exact code. Name the one change, the fixed inputs and the metric with its units. Identify the population and selection rule. State whether this is a measurement, replay or simulation.]

<details>
<summary>Reproduction details</summary>

[Give the data split, seeds, environment, device, dimensions and budget. For numerical work, record the evaluation order, accumulator, rounding mode and casts. Link the raw data or a versioned snapshot.]

</details>

## Experiments

### [Answered] [Which change did the comparison isolate?]

[State the result with its condition, quantity and denominator.]

[Keep any limitation that changes the decision here.]

<div class="paths"><div><b>Baseline</b>[What does the existing method do?]</div><div><b>Intervention</b>[Which single operation or assumption changes?]</div></div>

[Point to the input, row or mark that distinguishes the two explanations.]

<figure id="fig-1">
<div class="sample-chart" style="aspect-ratio:auto">[Figure 1 · show both measurements with units and a visible reference.]</div>
<figcaption>[State the finding or explain how to read the exception.]</figcaption>
</figure>

[What does this establish? Which alternative explanation survives and what comparison would separate it?]

<details>
<summary>Checks and underlying rows</summary>

[Link the supporting run. Give counts before and after filtering, matched IDs, repetitions, variation and sensitivity to assumptions. For a proof, state the premises and the claim. Report measured exceptions separately.]

</details>

<details class="guide">
<summary>Example · from one input to the next question</summary>

**Where did the gap disappear?** With a shift of 16, storing the two logits in BF16 first erased the gap of 1/32. Subtracting the maximum first preserved it. Both paths computed cross-entropy in FP32. [Recorded comparison](/experiments/rounding/#q1)

This pair shows how a tie can occur. How often does it occur on the same text at different checkpoints? [Checkpoint replay](/experiments/rounding/#q3)

The question index takes the first sentence of the answer. Make that sentence stand on its own. Each heading creates a link such as `#q1`. Check incoming links before reordering questions.

</details>

<details class="guide">
<summary>Example · one question in an essay and a record</summary>

**What did a tie check miss?** At step 143,000 of Pythia-70M, the logit gradient turned by more than 10° after BF16 rounding at 184 of the 299 positions (61.5%) that kept the same sole winner. [Tiny Shakespeare replay](/experiments/rounding/#winner-check)

[The Illusion of Precision](/tech/2026/12/19/illusion-of-precision.html#gradients) uses a capital list to explain how this can happen. The [worked essay](/experiments/template/essay.html#control) asks what changes if only Paris is rounded. The capital list illustrates the mechanism. The count above comes from a separate sample.

</details>

### [Testing] [What observation would change the first conclusion?]

[Name the missing control, the fixed inputs and the observation that would distinguish the explanations. Leave the answer open.]

<figure id="fig-2">
<div class="sample-chart" style="aspect-ratio:auto">[Planned · name the axes, units and reference. Leave unmeasured values blank.]</div>
<figcaption>[What will the comparison test?]</figcaption>
</figure>

<details class="guide">
<summary>Finishing the record</summary>

Keep negative results that affect the decision. Distinguish a single example from a frequency estimate, a reporting cutoff from a proof bound and a proxy from a measured training effect. Return to the original decision and name what remains unknown. Set `takeaway` once per language after all questions are answered. It supplies the summary and Takeaways.

</details>

## Related work

- [Link the closest prior result. Which question did it answer and under what conditions?]
- [Which assumption or cost still motivates this comparison? Cite the source beside the claim.]

## Acknowledgements

[Credit contributors, data, tools and computing resources.]

<p class="credit">The format draws on <a href="https://wenhaochai.com/exps/pretrain-practice-template.html">Wenhao Chai’s Experiment Template</a> and the <a href="https://openai.com/news/">OpenAI blog</a>.</p>

<details class="guide">
<summary>Files, run records and citation</summary>

Put optional files in the sibling folder `slug/`. The page offers `run.py` and `results.json` as downloads. Keep `code_sha256` tied to the source that ran. A plotting script named `figures.js` receives the parsed data as `experiment`. A stylesheet named `figures.css` applies to both editions.

Keep the numbered figure in Markdown. To insert localized HTML, replace the placeholder inside the figure with `<!-- graphic: comparison-en -->` or `<!-- graphic: comparison-ko -->` on its own line. Save the fragments as `comparison-en.html` and `comparison-ko.html`.

Each entry in `records` needs a setup `name`, a UTC timestamp `start`, elapsed `seconds` and a list of `figures`. For example, `[1]` links to `fig-1`. Use `name_ko` for a translated label. Reused runs count once under the first question they support. [Example files](/experiments/rounding/#files)

Verify every link, download, source revision and the generated BibTeX. Remove all author notes, sample blocks and bracketed prompts before sharing.

</details>
