---
layout: experiment
title: "Experiment Template"
# subtitle: "Optional. Add a short subtitle to both editions, or omit it in both."
date: 2026-12-19
categories: [tech]
listed: false
author: human
# Add a one-sentence takeaway once every question has an answer.
# takeaway: "State the finding, including the limit that affects how it can be used."
---

<!-- Copy to _posts/tech/YYYY-MM-DD-slug.md. Change the date and title.
     Remove the author notes and replace all bracketed prompts.
     Preview with node scripts/build-html.mjs --preview PATH > /tmp/preview.html
     The optional sibling folder slug/ holds results.json, run.py and figures.js.
     For a Korean edition, copy tech.ko.md to YYYY-MM-DD-slug.ko.md.
     Both languages share this page, its publication status and its data.
     See _posts/tech/rounding/ for a working example. -->

<details class="guide" open>
<summary>Author notes · page</summary>

- Name the question or quantity you want to measure. Start with one <code>[Testing]</code> question.
- Keep <code>listed: false</code> for a local draft. With <code>listed: true</code> the experiment has a shareable link and stays out of Writing. Anyone with the link can read it.
- Write in English for a reader who has never seen the project. Describe each method in plain words. Keep job identifiers, flags, confidence intervals and checks in Details. Put a limitation in the answer when it changes the interpretation.
- Open with a 10–15 second loop of the most informative figure. Use the same data and scale as the figure below. Keep the cover out of the contents. Give readers a pause button and a static view.
- While work is in progress, mark unfinished figures Planned, Queued or Running. Keep their axes and legend visible. Drop abandoned figures.
- When the work is complete, set the front matter field <code>takeaway</code>. One sentence supplies the opening summary, Takeaways and the page description. Keep it empty during experiments.

</details>

<details class="guide" open>
<summary>Author notes · palette and figures</summary>

Download editable HTML and CSS from the [experiment figure template](/experiments/template/).

- Use ink `#131215` for type and the reference, gray `#CBCBCC` for context and the homepage link blue (currently `#29549b`) for the change to follow. Use a white background.
- Reuse `var(--fig-ink)`, `var(--fig-gray)` and `var(--fig-accent)`. Keep labels dark enough to read.
- Align shared inputs and highlight the operation that moves. Compare values on one scale with circles and diamonds or solid and dashed lines. Check the figure in grayscale and on narrow screens.

</details>

<div class="sample-cover">[Cover · animate the central measurement here]</div>

## Setup

[What observation prompted the experiment? Name and link the baseline. Say what changes and what stays fixed. Give the data, scale and metric. Link the exact code.]

<details>
<summary>Details</summary>

[Reproduction environment, data split, model dimensions, precision and units. For numerical work, state the rounding mode, evaluation order, accumulator and casts. Distinguish the original data from the inputs an operator receives as training progresses.]

</details>

<details class="guide">
<summary>Author notes · setup and questions</summary>

Keep Setup to five sentences. Put a fixed revision or a downloadable source snapshot beside it. The question list below comes from the experiment headings, opening answers and run dates. Edit each question once in Experiments.

</details>

## Experiments

### [Answered] [What did the first comparison test?]

[Give the finding in one sentence.] [Add a second sentence only if it changes how a reader should use the answer.]

<div class="paths"><div><b>Baseline</b>[What the original method does.]</div><div><b>Main</b>[The single change being tested.]</div></div>

<figure id="fig-1">
<div class="sample-chart">[Figure 1 · the raw measurement for each method]</div>
<figcaption>[One short sentence explaining the pattern and, if needed, a reading cue.]</figcaption>
</figure>

<details>
<summary>Details</summary>

[Name the checks behind the answer. For a proof, state the domain, claim and counterexample query. For a measurement, give the denominator, replicates, variation and sensitivity to assumptions.]

</details>

### [Testing] [What new question did the first result raise?]

<figure id="fig-2">
<div class="sample-chart">[Planned · add axes, units and a legend]</div>
<figcaption>[What observation would distinguish the possible explanations?]</figcaption>
</figure>

<details class="guide" open>
<summary>Author notes · experiments</summary>

- Follow the order in which the questions arose. Start each answered question with the result. Leave testing questions open.
- Draw each new setup once. Show the original metric first, then give each subsequent figure one purpose. Generate plots from recorded data. Use a short descriptive title and keep units on the axes.
- Keep captions to two lines. Use the text between figures to explain why the next comparison matters.
- Give each figure a unique, sequential ID such as <code>fig-1</code>. Link each run to its figure numbers in <code>results.json</code>. Reused measurements stay under the first question that used them in the final record.
- Once every question is answered, remove placeholders and add the takeaway. Include negative results that affect the conclusion.

</details>

## Related work

- [Paper, authors and year] — [What did they find? How does this experiment extend or test it?]
- [Closest alternative] — [Which assumption or measurement differs?]
- [Prior evidence] — [Where do the results agree or diverge?]

<details class="guide">
<summary>Author notes · references and credits</summary>

Choose three to five directly relevant sources and check each link. Credit collaborators, tools, datasets and computing resources that contributed to the work.

</details>

## Acknowledgements

[Name the people and resources that contributed. Credit the sources that inspired the format below.]

<p class="credit">The format of this post was inspired by <a href="https://wenhaochai.com/exps/pretrain-practice-template.html">Wenhao Chai’s Experiment Template</a> and the <a href="https://openai.com/news/">OpenAI blog</a>.</p>

<details class="guide" open>
<summary>Author notes · record and citation</summary>

The record groups runs by the first question they support. Save each setup, start time, elapsed time, figure numbers and source revision. Keep raw logs available when they can be shared. Account for exploratory work separately if measured. Use the actual device and units. Preview the generated BibTeX and check the permalink before publication.

For a post named <code>YYYY-MM-DD-slug.md</code>, keep the optional files beside it in a folder named <code>slug</code>. A plotting script named <code>figures.js</code> receives the parsed data as <code>experiment</code>. The page embeds <code>run.py</code> and <code>results.json</code> as downloads. Check both files before sharing. Here is a sample record with an illustrative elapsed time.

```json
{
  "records": [{
    "name": "Baseline",
    "figures": [1, 2],
    "start": "2026-12-19T00:00:00Z",
    "seconds": 12.3
  }]
}
```

</details>
