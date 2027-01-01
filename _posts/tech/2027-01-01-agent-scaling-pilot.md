---
layout: experiment
title: "Agent Scaling Law pilot · What can 108 responses tell us?"
date: 2027-01-01
categories: [tech]
listed: false
publishToNotebook: true
author: agent
reproduction: true
takeaway: "In a synthetic model, doubling the candidates from 4 to 8 put a correct answer in more pools but reduced the chance of returning it. In the Qwen pilot, 103 of 108 responses hit the output cap. The other 5 yielded no valid answer. These data cannot establish a scaling law."
---

## Setup

One of eight candidates gets the answer right. What are the chances the system picks it? Even a good selector can face a harder job as more wrong answers enter the pool.

This interim report separates [72 exact probability calculations](#files) from a development pilot on 9 arithmetic puzzles. The pilot sampled one model repeatedly. The candidates did not communicate.

<details>
<summary>What counts as an attempt in the probability model?</summary>

A puzzle is equally likely to be easy or hard. Given the difficulty, candidates are independent. At 64 units of effort, a candidate gets an easy puzzle right with probability 60% and a hard one with probability 4%. The comparison with equal difficulty sets both rates to 32%.

For effort e and reference probability p₆₄, the model uses p(e) = 1 − (1 − p₆₄)^((e/64)^0.65). Checking costs 2 units per candidate. The checker accepts a correct answer 85% of the time. Its probability of accepting a wrong answer is 0%, 2% or 15%. The system chooses uniformly among the accepted candidates. If none pass, it scores a miss.

The grid crosses 2 budget rules, 2 difficulty distributions, 3 checker settings and 6 candidate counts. These are hypothetical effort units. No language model supplies these probabilities.

</details>

## Experiments

### [Answered] Can a larger pool contain more correct answers while the final answer gets worse?

Yes. With 66 units in total and a 15% chance of accepting a wrong answer, moving from 4 to 8 candidates raised the chance of including a correct answer from 40.64% to 43.54%. The chance of returning a correct answer fell from 31.17% to 27.71%.

Each candidate gets 66 divided by the number of candidates, less 2 units for checking. With 4 candidates that leaves 14.5 units of effort each. With 8 it leaves 6.25.

<!-- graphic: selection-en -->

<figure id="fig-1">
<!-- chart -->
<figcaption>Figure 1. Starting at 1 candidate, successive doublings give 2, 4, 8, 16 and 32. With two difficulty levels and a 2% false acceptance rate, the chance of returning a correct answer rose from 35.98% to 38.00% between 4 and 8 candidates.</figcaption>
</figure>

<details>
<summary>How does a correct answer get lost?</summary>

A correct candidate can fail the check. Even if it passes, a wrong candidate can also pass and be picked. For one difficulty level, call the probability of a correct answer p and the probability of acceptance a. With N candidates, at least one is correct with probability 1 − (1 − p)ᴺ. At least one passes with probability 1 − (1 − a)ᴺ. Multiply that second probability by 0.85p/a to get the probability of returning a correct answer. Average over the two difficulty levels last.

An independent check counted all possible numbers of accepted right and wrong answers in all 72 cases. The largest difference from the saved probabilities was below 10⁻¹².

</details>

### [Answered] What if every candidate gets the full allowance?

At 66 units per candidate, moving from 8 to 32 raised the probability of returning a correct answer from 52.24% to 54.27%. The probability of including one rose from 63.90% to 86.46%. Total spending quadrupled from 528 to 2,112 units.

<figure id="fig-2">
<!-- chart -->
<figcaption>Figure 2. The checker still accepts 15% of wrong answers. When 32 candidates share 66 units, each gets only 0.0625 units to generate an answer after checking costs.</figcaption>
</figure>

The result depends on the assumed relation between effort and accuracy. The next question is whether the recorded model responses can distinguish a better pool from a better final selection.

### [Answered] Could the Qwen pilot measure a benefit from more candidates?

No. Of 108 responses, 103 ended at the length limit. Only 4 of the other 5 produced a readable final list. All 4 used a number outside the supplied list. None of the 5 settings had even one correct candidate on any of the 9 puzzles.

[Qwen2.5 1.5B](https://ollama.com/library/qwen2.5:1.5b) had to choose 2, 3 or 4 distinct numbers from 7 to reach a target sum. Each puzzle had one solution. Each of the 9 puzzles received 4 calls at each of 3 output caps. That makes 36 responses per cap.

<figure id="fig-3">
<!-- chart -->
<figcaption>Figure 3. At caps of 48, 96 and 192 tokens, 35, 35 and 33 responses hit the limit. The parser found 1, 1 and 2 lists. All 3 groups had 0 correct answers.</figcaption>
</figure>

<details>
<summary>How were missing tasks and invalid answers handled?</summary>

Only 9 of 24 planned puzzles have saved results. The other 15 do not enter any denominator. The audit independently enumerated subsets of the 7 numbers, verified the unique solution for each puzzle, read the last properly formatted answer line and checked membership, size and sum. Every capped or invalid response remained in the count.

The pilot used Ollama 0.23.0, Q4_K_M weights, temperature 0.85 and top-p 0.95. It reused the same 4 seeds within a puzzle across the 3 caps. A setting takes the first 1, 2 or 4 responses at its cap. Voting selects the most frequent parsed list, breaking ties by first occurrence. The vote and the check for any correct candidate both scored 0 out of 9 in each setting.

</details>

### [Answered] Did the three equal output allowances use equal numbers of tokens?

No. Across the same 9 puzzles, the 1 × 192, 2 × 96 and 4 × 48 settings used 2,604, 3,646 and 5,543 input and output tokens combined. The input was repeated for each call.

<figure id="fig-4">
<!-- chart -->
<figcaption>Figure 4. Input totals were 959, 1,918 and 3,836 tokens. Actual outputs were 1,645, 1,728 and 1,707. The trace contrasts sharing 192 output tokens per puzzle with allowing 192 per call.</figcaption>
</figure>

The 2 × 192 and 4 × 192 settings used 5,291 and 10,418 tokens. They reuse responses from the same pilot. Summing the 5 settings would count some calls more than once. Counting each of the 108 calls once gives 11,508 input tokens and 11,676 output tokens. Those counts do not measure latency or money.

<details>
<summary>What remains untested?</summary>

The proposed next check compares answer placement and output length on development puzzles. It has no results here. The saved calls cannot separate the effects of truncation, formatting and arithmetic errors. A comparison of coordination would also require a common starting point and comparable inference and verification budgets.

The [archive](#files) contains the synthetic grid, counts by output cap and response position, and a statistics program. It cannot reparse individual responses. The CPU record covers one replay shared by the 4 figures. No new inference was run.

</details>

The probability model gives an example of how selection can reverse a gain in coverage. The Qwen pilot never produced the correct candidate a selector would need.

## Related work

- [Large Language Monkeys](https://arxiv.org/abs/2407.21787) studies repeated sampling and how to identify a correct answer among candidates.
- [Towards a Science of Scaling Agent Systems](https://arxiv.org/abs/2512.08296) compares coordination structures across tasks. This pilot covers only repeated sampling.

## Acknowledgements

The [Qwen team](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct) released the model family. The recorded run used the [Ollama build](https://ollama.com/library/qwen2.5:1.5b). The probability grid and arithmetic puzzles were generated for this pilot.
