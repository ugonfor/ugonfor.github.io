---
layout: essay
title: "Technical essay template"
subtitle: "[Under what condition would the reader make a different decision?]"
date: 2026-12-25
categories: [tech]
listed: false
author: human
---

<!-- Save the pair as _posts/tech/YYYY-MM-DD-slug.md and YYYY-MM-DD-slug.ko.md.
     Update the date and title. Preview both languages from the site root.
     node templates/preview.mjs _posts/tech/YYYY-MM-DD-slug.md > preview.html
     This outline is for a long essay. Keep the sections the argument needs.
     Remove prompts before publishing and check the links in the contents. -->

**Table of Contents**

1. [TL;DR](#tldr)
2. [Motivation](#motivation)
3. [An unexpected result](#example)
   1. [The operation that changed](#operation)
   2. [A control that distinguishes two explanations](#control)
4. [Does it happen on other inputs?](#frequency)
5. [Open questions](#open-questions)

<h2 id="tldr">TL;DR</h2>

- [Which decision does the reader use this check to make?]
- [Give the result the check missed and the condition under which it happened.]
- [What else should the reader check? What is still unknown?]

<h2 id="motivation">Motivation</h2>

[Start with a decision about an implementation or a result. Show what the existing method does well.]

**[What observation would make the reader reconsider relying on that method?]**

<h2 id="example">An unexpected result</h2>

<h3 id="operation">The operation that changed</h3>

[Choose an input whose outcome the reader can predict. Give the expected and observed values in the same units.]

[Mark the first operation where the results diverge in a short code sample or diagram. Define the symbols needed to explain the difference.]

<h3 id="control">A control that distinguishes two explanations</h3>

[Give the two most plausible explanations. If one thing changes at a time on this input, where do their predictions differ?]

<figure id="fig-control">
<p>[Place both results next to their common reference. Make the difference visible at rest.]</p>
<figcaption>[Which mark reveals the change? Give the units, the reference and a link to the matching test.]</figcaption>
</figure>

[Separate the observation from the explanation. If you used an equation, apply it to the first input to explain the result.]

<h2 id="frequency">Does it happen on other inputs?</h2>

[How was the first example selected? What sample would support a claim about frequency?]

<figure id="fig-population">
<p>[Show the full sample and the subset that survived the filter. For a paired comparison, explain how items were matched.]</p>
<figcaption>[What changes with the denominator? Give the reporting rule and link to the underlying data.]</figcaption>
</figure>

[Under what conditions did the observation repeat? Limit the conclusion to outcomes the experiment measured.]

<h2 id="open-questions">Open questions</h2>

[Return to the original decision. What should the reader check now? Which measurement could separate the remaining explanations?]

<h2 id="references">References</h2>

- [Name the primary source for each result and link it beside the claim as well.]

<h2 id="appendix">Appendix</h2>

[Link to the inputs, code and raw measurements in the record. Put `?lang=ko` before the fragment in Korean links.]

<!-- Worked example https://ugonfor.kr/experiments/template/essay.html
     Figures and experiment record https://ugonfor.kr/experiments/template/
     Put optional HTML figures in the sibling slug/ directory and align their order in both languages. -->
