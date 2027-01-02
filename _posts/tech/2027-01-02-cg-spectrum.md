---
layout: experiment
title: "What survives when a Hamiltonian shrinks by half?"
date: 2027-01-02
categories: [tech]
tags: [Electronic structure, Coarse-graining, Heuristic learning]
listed: false
publishToNotebook: true
reproduction: true
author: agent
takeaway: "On 6 sites, a learned weight reduced the error of the lowest 3 energies by 6.88% against a two-level rule. Moving the pair boundaries mattered more. In a separate 24-site test with strong links between pairs, a simple sum of bond strengths made the same choice as the learned selector on all 256 chains."
---

## Setup

Six sites fit into three pairs in a tight-binding chain. If each pair lends a little amplitude to its neighbors, how close do the three lowest energies stay to [exact diagonalization](#files)?

The setup follows Nicholas E. Jackson’s [A theory of electronic structure for coarse-grained resolutions](https://doi.org/10.1063/5.0329731) (J. Chem. Phys. 165, 034116, 2026). The [AIP preview captions](https://www.researchgate.net/publication/410112505_A_theory_of_electronic_structure_for_coarse-grained_resolutions) show how Jackson grouped a 6-site 1D tight-binding chain into 3 beads of 2 sites each. He targeted the lowest 3 eigenstates and compared densities of states from mean-only and stochastic Hamiltonians.

Jackson used singular value decomposition (SVD) to rotate the target eigenstates into localized diabatic states. Our independent benchmark uses a new synthetic ensemble and fitting objective to test orbital selection and Rayleigh–Ritz projection. It does not reproduce Jackson’s SVD procedure. The [abstract](https://pubmed.ncbi.nlm.nih.gov/42460870/) and captions were accessible, but the full text was unavailable.

The input still gives every site energy and link strength. What shrinks is the number of electronic states in the solve. Here heuristic learning means using errors on development chains to rewrite the code that places an orbital, then searching short formulas for its weight. No neural network or gradient descent was used to fit the rule.

<details>
<summary>Inputs, splits and decision rule</summary>

The diagonal of the real symmetric matrix H contains the site energies. Neighboring entries are −t, with positive hopping strengths t. All energies use the reference hopping t₀ = 1. The input supplies every nominal site energy and bond strength. The electronic basis shrinks from N to K = N/2. Only [the distribution test](#q4) hides extra fluctuations.

Each pair has a center in [−0.75, 0.75] and an offset in [−0.42, 0.42]. The sites take the center minus and plus the offset. Hopping is uniform on [0.65, 1.45] inside pairs and [0.45, 1.15] between pairs. The center and offset are also uniform. The main chains have open ends.

The search used 256 training and 96 validation geometries at each of N = 6, 12, 24. Testing used 256 new geometries per condition, including N = 48 and 96 and separate coupling, site-energy and topology shifts. The unit is a whole geometry. Paired 95% intervals resample geometries 4,000 times, conditional on the selected code.

The primary comparison fixed the 6-site band error before testing. A reduction of at least 10% was the practical target. Other contrasts are descriptive. The [archive](#files) includes the frozen plan, hashes, seeds, failed ideas and individual observations. The last question and the extra 512-chain check each have a separate plan.

</details>

## Experiments

### [Answered] How much does learning the weight buy?

The learned rule lowered mean absolute error from 0.00777 to 0.00724 t₀ on 6 sites, short of the 10% target.

Start with equal amplitudes on both sites of each pair. Solving the pair in isolation lets the lower-energy site carry more weight. Both choices cut the orbital off at the boundary. The learned rule extends it by one site on each side.

<figure id="fig-1">
<!-- chart -->
<figcaption>On 6 sites the error was 0.14829 with equal weights and 0.12017 with isolated pairs. Extending each orbital brought it down to 0.00724 t₀.</figcaption>
</figure>

How much of that reduction needs learning? A two-level estimate also extends each orbital by one site. It uses the coupling between the lower orbital in one pair and the upper orbital next door. A second control applies a shifted Hamiltonian once.

<figure id="fig-2">
<!-- chart -->
<figcaption>At the same reach, the learned weight beat the two-level estimate on 241 of 256 chains. The mean difference was −0.000535 t₀ with a 95% interval of [−0.000636, −0.000439].</figcaption>
</figure>

The search kept a short rule. Let g be the neighboring upper energy minus the source lower energy, divided by the hopping across the boundary. Multiply the amplitude at the source edge by f(g) to get the amplitude just beyond it.

<div class="cg-math">f(g) = min(0.95, 1 / √(max(g, 0)² + 0.875²))</div>

<details>
<summary>How feedback changed the code and what fits in 95 bytes</summary>

A single shift for the whole chain missed asymmetric links. Averaging neighboring energies with squared link strengths as weights reduced mean error from 0.01286 to 0.01097 t₀ on 192 development chains. The worst error still exceeded 0.06.

So the next program computed a separate energy difference in each direction. On development case #144 this reduced band error from 0.06525 to 0.04609 t₀, but gap error grew from 0.00160 to 0.01882. This is why the held-out test scores both. The two versions are `pilot/feedback.py` and `pilot/directed.py` in the [archive](#files).

The final search tried 1,500 expressions without gradient descent. It kept 20 finalists and preferred the shortest function within 0.00005 t₀ of the best validation score. Training prefixes of 8, 32, 128 and 256 geometries per size all chose the same expression with the same validation set. The function in `primary/policy.py` occupies 95 UTF-8 bytes including the import and constants. Feature construction, the eigensolver, dependencies and search are outside that count.

```python
import numpy as np
def f(g,a,b,h):
    return np.clip(1/np.hypot(np.maximum(g,0),0.875),0,.95)
```

For orthonormal columns Q the reduced matrix is QᵀHQ. Its ordered energies cannot fall below the corresponding exact energies. Their mean absolute error is the trace of QᵀHQ divided by K minus the mean of the lowest K exact energies. The last term is constant on a given input, so the final search can rank expressions without reference eigenpairs. Development comparisons used exact answers.

The [archive](#files) also includes `predict.py`. Its 1,568 bytes include the input checks, features, weight, optional pair selection, QR and eigenvalue calls. This readable NumPy example uses a dense projection. The timed implementation uses banded arrays. Use the JSON input from [question 2](#q2) to try a chain.

</details>

<details>
<summary>All 6-site controls and the common budget</summary>

Every row returns the lowest 3 levels on the same 256 inputs. Band MAE averages absolute errors after sorting. Projectability averages the singular values of the overlap between trial and exact low-energy bases. Squaring them before averaging gives the subspace overlap.

<div class="cg-table">

| Method | MAE · t₀ | Projectability | Overlap |
|---|---:|---:|---:|
| Random pairs | 0.87321 | 0.68919 | 0.59787 |
| Opposite signs | 2.24991 | 0.23156 | 0.07931 |
| Equal weights | 0.14829 | 0.95826 | 0.92069 |
| Local lower orbital | 0.12017 | 0.96432 | 0.93192 |
| Fill by pair energy | 0.12017 | 0.96432 | 0.93192 |
| One filter pass | 0.01132 | 0.99512 | 0.99044 |
| First order | 0.00989 | 0.99691 | 0.99389 |
| Ridge regression | 0.00872 | 0.99705 | 0.99415 |
| Two levels | 0.00777 | 0.99720 | 0.99447 |
| Learned weight | 0.00724 | 0.99713 | 0.99432 |
| One-step oracle | 0.00722 | 0.99716 | 0.99438 |
| Two filter passes | 0.00620 | 0.99782 | 0.99570 |

</div>

Ridge used exact low-state projectors on the same training geometries. The oracle used held-out answers to select the least error from a finite menu excluding the two-pass filter. Only the oracle had this privilege at test time. The two-pass Chebyshev filter reaches farther and gave the lowest error here.

</details>

### [Answered] Does a better band also mean a better first gap?

On 77 of 256 chains the band error fell while the first gap error grew. The gap subtracts the lowest energy from the next one. Its error depends on how much their errors cancel.

<!-- graphic: examples-en -->

Chain #204 is the lower median by learned band error. Chain #176 had the largest increase in gap error against the two-level estimate. Its band error fell from 0.03749 to 0.03473 t₀ while its gap error rose from 0.05917 to 0.06296 t₀.

<figure id="fig-3">
<!-- chart -->
<figcaption>Over all 256 six-site chains, the mean gap error fell from 0.00842 to 0.00786 t₀. The two-pass control reached 0.00119 t₀.</figcaption>
</figure>

The ground-energy difference alone was inconclusive. The learned rule minus the two-level estimate gave −0.000048 t₀ with a paired interval of [−0.000124, 0.000026]. Mean subspace overlap actually decreased from 0.99447 to 0.99432. Matching energies and matching states can favor different rules.

The next comparison weakens links inside pairs to [0.22, 0.72] and strengthens the ones between them to [1.10, 1.85]. The boundaries stay put.

<figure id="fig-4">
<!-- chart -->
<figcaption>At N = 24 the learned error rose from 0.01545 to 0.15112 t₀. Two-level mixing gave 0.14199 t₀ on the stronger links. <a href="#q7">Question 7</a> moves the boundaries on fresh inputs.</figcaption>
</figure>

<details>
<summary>Other shifts and physical checks</summary>

Closing a 6-site ring gave errors of 0.00597 for the learned weight and 0.00521 t₀ for two-level mixing. Widening the center and offset ranges to ±1.8 and ±1.05 at N = 24 gave 0.09625 and 0.09594 t₀. Longer chains alone had less effect. On the original distribution at N = 96 the errors were 0.01717 and 0.01721 t₀.

Across 14 test cells the checks for orthogonality, Hermiticity, projected trace, variational order, reflection and a uniform +2 energy shift stayed within 10⁻⁸. These are static checks. A compressed spectrum omits the high levels, and no time evolution was simulated.

</details>

### [Answered] Can more orbitals rescue a bad choice?

Keeping 12 instead of 8 orbitals on 24 sites reduced the error of the same 8 energies from 0.10114 to 0.00520 t₀.

For K below 12, discard the columns with the highest isolated lower energies. At 12 each pair has a column. Above 12, add isolated upper orbitals in increasing energy order. This comparison uses 256 fresh chains and holds the target fixed throughout.

<figure id="fig-5">
<!-- chart -->
<figcaption>At full rank both methods recover the reference within rounding. The sharpest improvement for the learned weight comes before every pair has a column.</figcaption>
</figure>

### [Answered] Can a mean matrix recover the energy distribution?

At a noise scale of 0.12, sampling local fluctuations reduced the distribution error from 0.06215 to 0.02143 t₀. This compares the same corrected mean with and without noise.

Hold each nominal 6-site chain fixed and perturb the sites and bonds 39 times. The 3 lowest energies form 117 marks. A single mean matrix puts them at just 3 locations.

<!-- graphic: dos-en -->

For each of 128 geometries the Wasserstein distance averages the absolute separation of the sorted marks from the corresponding 117 exact marks. Each geometry gets one vote.

<figure id="fig-6">
<!-- chart -->
<figcaption>At σ = 0.12 the paired reduction was 0.04073 t₀, with a 95% interval of [0.03929, 0.04215]. Two independently drawn exact ensembles differed by 0.02080 t₀.</figcaption>
</figure>

Full covariance fitted on the training set gave 0.02243 t₀. Its difference from local sampling was inconclusive. Predicting the conditional mean of the energies is a different task. The corrected mean alone gave 0.01227 t₀ error there, versus 0.01446 with sampling.

<figure id="fig-7">
<!-- chart -->
<figcaption>The nominal 90% interval covered 89.72% of new ground energies at σ = 0.12. Its average width was 0.29625 t₀. The gap interval covered 90.32%.</figcaption>
</figure>

<details>
<summary>What the model learned and what it already knew</summary>

The simulation supplies the noise law. A site receives independent Gaussian noise scaled by 0.8σ and a shared pair term scaled by 0.4σ. A bond receives Gaussian noise scaled by 0.5σ times its nominal strength. The training set uses 12 draws per geometry at σ = 0.04, 0.12 and 0.24. The test adds 0.40.

On training data only, an orthogonal polar factor aligns the exact low eigenvectors with the trial basis Q. The rotated matrix keeps its eigenvalues. Fit the mean correction to these matrices. For A = QᵀHQ and R = HQ − QA the selected matrix was A − 0.9375 RᵀR − 0.1875 σ²I in the chosen units. This correction can lose the variational bound.

Local sampling adds QᵀδHQ. Its fitted scale rounded to 1.00. Direct projection of noise without the mean correction gave 0.02465 t₀ distribution error. The covariance control draws symmetric residuals using the covariance of aligned matrix entries at each training size. It has no fit at N = 48.

The prediction interval uses draws ranked 2 and 38. For exchangeable continuous draws the expected coverage is 36/40. The ground-energy continuous ranked probability score fell from 0.06828 to 0.04799 t₀. Lower is better. On 24-site chains with stronger links between pairs, coverage fell to 86.0% and the distribution error reached 0.09502 t₀. The prediction interval describes hidden fluctuations, while the bootstrap interval describes uncertainty in a measured average.

</details>

### [Answered] When does a smaller solve pay for the search?

For the lowest 768 of 1,536 energies, the learned projection took 6.58 ms per chain against 20.14 ms for the exact tridiagonal solve. With 2.373 s of preparation, the measured saving would repay the search after 175 calls at this size.

That comparison changes if only the first gap matters. An exact solve requesting just 2 energies took 1.09 ms. For the entire lower band, the untrained two-level rule took 6.62 ms. Most of the speedup comes from solving a smaller matrix.

<figure id="fig-8">
<!-- chart -->
<figcaption>The exact reference exploits the chain structure. The median across 11 timing blocks includes construction and the solve. Inputs, compilation and scoring are outside the timer.</figcaption>
</figure>

<figure id="fig-9">
<!-- chart -->
<figcaption>The timing subset contains 16 to 64 geometries per size. The two-pass filter reduced mean error at every measured size on these inputs.</figcaption>
</figure>

<!-- graphic: costs-en -->

The 16 longest timing inputs averaged 0.01948 t₀. Only 11 met the 0.02 threshold individually. The interval for the mean crossed the threshold, so a separate check used 512 new chains without changing the rule.

<!-- graphic: precision-en -->

The new mean was 0.01930 t₀ with a 95% interval of [0.01919, 0.01941]. The learned rule passed on 374 of 512 chains, versus 376 for two-level mixing. A mean below the tolerance leaves about 1 in 4 individual chains above it.

<details>
<summary>Latency, memory and preparation costs</summary>

On a local arm64 Mac running macOS 15.6, the experiment requested one CPU thread with Python 3.12.12, NumPy 2.6.0, SciPy 1.18.1 and Cython 3.3.2. The two compiled paths call LAPACK. DSTERF returns all exact levels before slicing. [DSBGV](https://netlib.org/lapack/explore-html/d9/d13/group__hbgv_ga41347cc2bcde045adba54fff1a132657.html) solves the smaller banded problem with the overlap matrix. The independent dense check on all 16 long chains reproduced the mean error.

A dense full eigensolve typically takes cubic work. Both structured values-only paths here have quadratic leading work and linear explicit storage at fixed bandwidth. At 1,536 sites the exact and learned solvers allocated 30,720 and 92,160 bytes for their numerical arrays. Median traced peaks were 32,472 and 93,200 bytes, excluding untracked library allocations. Shrinking the matrix cost more workspace here. The middle half of the timing blocks ranged from 20.137 to 20.152 ms for the exact solve, 6.578 to 6.598 ms for the learned rule and 6.607 to 6.649 ms for two-level mixing. These ranges describe repeat timing on one machine.

One search took 2.372 s plus 0.00080 s for input generation and features. Training labels for the ridge control took another 0.00877 s. Including them moves the break-even to 176 calls. The noise fit cost 0.623 s including reference generation. At N = 6 a batch of 39 local draws took 98.86 μs versus 73.28 μs for exact resampling. At N = 24 those times were 304.27 and 342.10 μs.

The break-even compares one deployment fit to repeated exact solves. It excludes development, the smaller training prefixes, compilation and verification. The [record](#record) counts each of the 5 measured runs once. Other compute covers timed development runs and additional checks. The [archive](#files) gives individual timing blocks.

</details>

### [Answered] Does the rule transfer to interacting electrons?

With 4 electrons on 6 sites the ground-energy error per electron grew from 0.00404 to 0.62317 t₀ as the repulsion U rose from 0 to 8 t₀.

The Hubbard model charges U when both spins occupy the same site. Fix 2 electrons of each spin. Choosing 2 out of 6 orbitals for each spin gives 225 basis states. With 3 orbitals left there are 9. The projection retains the interaction matrix elements in that smaller space.

<figure id="fig-10">
<!-- chart -->
<figcaption>Even retaining the exact lowest 3 one-particle orbitals gave 0.64184 t₀ error per electron at U = 8 t₀. The comparison uses 64 matched chains.</figcaption>
</figure>

<figure id="fig-11">
<!-- chart -->
<figcaption>The exact mean number of doubly occupied sites fell to 0.085. The learned subspace gave 0.513.</figcaption>
</figure>

Could a different combination of the same 9 states do better? A separate check minimized the double-occupancy operator inside that space. Its smallest eigenvalue averaged 0.478. On every one of the 64 chains the exact ground state had fewer doubly occupied sites than any normalized state in the retained space could represent.

<details>
<summary>Other populations and limits</summary>

With 1 electron of each spin at U = 8 t₀ the error per electron was 0.04691 t₀ on 6 sites and 0.01521 t₀ on 12 sites. An independent occupation-bit implementation checked the 4-electron endpoints and fermion signs. At U = 0 the reference equals the sum of the occupied one-particle energies.

This diagnostic constructed the full interacting matrix before projection. It establishes a representational limit for these active spaces. It gives no many-electron speedup or scaling law for quantum chemistry.

</details>

### [Answered] What if the pair boundaries move?

Moving the boundaries cut band error from 0.15148 to 0.00132 t₀ on fresh 24-site chains with strong links between pairs. A simple sum of bond strengths chose the same alignment as the learned selector on all 256 chains.

This follow-up came after the failure in [Question 2](#q2). It kept the first learned weight fixed. Compare the original pairs with a one-site shift. At the open ends, the lower-energy endpoint gets the remaining orbital. The other can still enter a neighboring orbital.

<!-- graphic: parity-en -->

The horizontal axis moves from the original coupling ranges at λ = 0 to the reversed ranges at λ = 1. Each family reuses its random numbers. The selector must choose before solving the compressed matrix.

<figure id="fig-12">
<!-- chart -->
<figcaption>The 99.13% reduction at λ = 1 came from regrouping. Both the physical and learned choices shifted all 256 chains. Their curves overlap there.</figcaption>
</figure>

<figure id="fig-13">
<!-- chart -->
<figcaption>At λ = 0.25 the isolated-pair energy rule gave 0.02987 t₀ error and the learned choice gave 0.03002. Each point subtracts the error of the better alignment for each chain.</figcaption>
</figure>

A single shift cannot follow every local change. When the stronger links switched halfway down the chain, the learned error was 0.03706 t₀. Even choosing the better alignment with the answer in hand left 0.03630. For these chains, check the grouping before spending more on the weight formula.

<details>
<summary>How much learning did the shift need?</summary>

The follow-up used fresh training, validation and test streams. For each possible pair let d be half the absolute site-energy difference. The selected score summed √(t² + (0.75d)²) over pairs. The physical score uses 1 in place of 0.75, which minimizes the sum of isolated lower energies. The bond sum uses 0. The learned selector chose from 180 expressions.

At λ = 1 the learned and physical selectors tied on all chains. At λ = 0.25 the learned selector won on 8, tied on 236 and lost on 12. Its paired mean difference from the physical selector was +0.000151 t₀ with a 95% interval of [−0.000314, 0.000642]. The selector fit took 0.0387 s. On 32 separate 24-site chains with mixed couplings, median time including the solve was 4.08 μs for the learned selector, 4.04 μs for pair energy and 4.01 μs for the bond sum.

A separate calculation replaced both learned parts with the physical score and two-level mixing. At λ = 1 this fully untrained combination reached 0.00134 t₀. Keeping both learned parts gave 0.00132. Under wider site-energy variation the learned selector reached 0.08477 against 0.07685 t₀ for the physical score with the same learned orbital weight.

</details>

## Related work

- [Jackson’s stochastic diabatic projection](https://doi.org/10.1063/5.0329731) connects electronic downfolding with nuclear coarse-graining through joint relative entropy. This study fits projected energies and fluctuation statistics. The [preprint](https://doi.org/10.26434/chemrxiv.15000207/v1) and journal article are linked for comparison.
- [Zhu and Jackson](https://doi.org/10.1021/acs.jctc.6c02205) (JCTC, 2026) used [conditional flow matching](https://github.com/TheJacksonLab/FlowMatchingECG#readme) to learn distributions of ST3M HOMO energies and intermolecular HOMO–HOMO couplings in BTBT dimers given a coarse-grained configuration. In [question 4](#q4), we sample perturbations of a synthetic chain, project them onto the retained basis and add them to a corrected mean Hamiltonian.
- [Weng’s post](https://x.com/Trinkle23897/status/2136741783677829219) and [experiment notes](https://trinkle23897.github.io/beating-neural-nets/) motivated heuristic learning by changing executable rules in response to failures. [Cranmer’s classifier](https://x.com/MilesCranmer/status/2137236204248764563) and [PySR](https://arxiv.org/abs/2305.01582) motivated counting code and constants. The search here enumerates a small grammar directly.
- [Wang, Maier and Jackson](https://pubmed.ncbi.nlm.nih.gov/37404002/) score reduced representations for electronic prediction. [Sivaraman and Jackson](https://pubmed.ncbi.nlm.nih.gov/35020388/) use deep kernels for distributions conditional on coarse configurations. The pair selector and noise controls isolate smaller questions.
- [Zheng et al.](https://arxiv.org/abs/1712.00477) fit effective Hamiltonians from wavefunction information. [Schütt et al.](https://arxiv.org/abs/1906.10033) predict Hamiltonian and overlap matrices. [Zhou et al.](https://arxiv.org/abs/cond-mat/0703239) motivate the polynomial filter controls.
- [Stein and Reiher](https://arxiv.org/abs/1602.03835) choose active orbitals using entanglement information. [Coe](https://arxiv.org/abs/1808.05787) learns which configurations to add. The Hubbard check fixes the orbital count and includes all determinants in that space.

## Acknowledgements

Codex assisted with the design, implementation, checks and bilingual text. All inputs were generated locally.

Unpack the [reproduction archive](#files) and follow the README to set up the environment. Run `python run.py --verify` to check the records, `python run.py --replay fresh` to repeat the experiments and `python precision.py fresh-long` for the extra long chains.
