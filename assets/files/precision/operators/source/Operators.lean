/- Lean and mathlib 4.24.0. Real-valued implications only.
   The companion checks.py covers the concrete FP32 to BF16 boundary and
   the finite scalar coefficient check separately. No claim about a GPU kernel. -/
import Mathlib.Analysis.SpecialFunctions.Trigonometric.Basic
import Mathlib.Algebra.Order.BigOperators.Ring.Finset
import Mathlib.Tactic.Linarith
import Mathlib.Tactic.Positivity
import Mathlib.Tactic.FieldSimp
import Mathlib.Tactic.Ring
import Mathlib.Tactic.NormNum

noncomputable section
namespace Precision
open Real Finset
variable {ι : Type*}

/-- At fixed mean square and epsilon, only the intermediate rounding changes.
a and b denote the two stored results. e bounds the normalized intermediate.
d and f bound the two output-rounding errors. -/
theorem rms_cast_gap {u q γ a b e d f : ℝ}
    (hu : |q - u| ≤ e) (ha : |a - γ*q| ≤ d) (hb : |b - γ*u| ≤ f) :
    |a - b| ≤ d + |γ| * e + f := by
  calc
    |a - b| = |((a - γ*q) + γ*(q-u)) + (γ*u - b)| := by ring_nf
    _ ≤ |(a - γ*q) + γ*(q-u)| + |γ*u - b| := abs_add_le _ _
    _ ≤ |a - γ*q| + |γ*(q-u)| + |γ*u-b| :=
        add_le_add (abs_add_le _ _) le_rfl
    _ ≤ d + |γ| * e + f := by
        rw [abs_mul, abs_sub_comm (γ*u) b]
        exact add_le_add (add_le_add ha (mul_le_mul_of_nonneg_left hu (abs_nonneg _))) hb

/-- The same rotation on both vectors scales a dot product by c²+s².
The pair (c,s) may be a rounded look-up table entry. -/
theorem rotary_pair (c s x y u v : ℝ) :
    (c*x-s*y)*(c*u-s*v) + (s*x+c*y)*(s*u+c*v) =
    (c^2+s^2)*(x*u+y*v) := by ring

theorem rotary_exact (t x y u v : ℝ) :
    (cos t*x-sin t*y)*(cos t*u-sin t*v) +
    (sin t*x+cos t*y)*(sin t*u+cos t*v) = x*u+y*v := by
  rw [rotary_pair, Real.cos_sq_add_sin_sq, one_mul]

theorem rotary_stored :
    (69/128:ℝ)^2+(215/256:ℝ)^2=65269/65536 := by norm_num

/-- Separate every selected score from every unselected one.
These lemmas say nothing about a library's tie-breaking policy. -/
theorem gap_guard {x y a b e : ℝ}
    (ha : |a-x| ≤ e) (hb : |b-y| ≤ e) (hg : 2*e < x-y) : b < a := by
  linarith [(abs_le.mp ha).1, (abs_le.mp hb).2]

theorem cutoff_guard {q : ℝ → ℝ} (h : Monotone q)
    {x y lo hi : ℝ} (hx : hi ≤ x) (hy : y ≤ lo) (hg : q lo < q hi) :
    q y < q x := lt_of_le_of_lt (h hy) (lt_of_lt_of_le hg (h hx))

/-- Weighted Cauchy bound on the bias-corrected adaptive term.
a and b are the positive-history coefficient vectors, ordered newest first.
No restriction on the gradient history g. -/
theorem adaptive_bound (s : Finset ι) (a b g : ι → ℝ)
    (hb : ∀ i ∈ s, 0 < b i) {C ε : ℝ} (hc : 0 ≤ C) (he : 0 < ε)
    (h : ∑ i ∈ s, (a i)^2 / b i ≤ C^2) :
    |(∑ i ∈ s, a i * g i) / (√(∑ i ∈ s, b i * g i ^ 2) + ε)| ≤ C := by
  have hv : 0 ≤ ∑ i ∈ s, b i * g i ^ 2 :=
    sum_nonneg fun i hi => mul_nonneg (hb i hi).le (sq_nonneg _)
  have hcs := sum_sq_le_sum_mul_sum_of_sq_eq_mul s
    (r := fun i => a i * g i) (f := fun i => (a i)^2 / b i)
    (g := fun i => b i * g i ^ 2)
    (fun i hi => div_nonneg (sq_nonneg _) (hb i hi).le)
    (fun i hi => mul_nonneg (hb i hi).le (sq_nonneg _))
    (fun i hi => by have bi := (hb i hi).ne'; field_simp)
  have hs := le_trans hcs (mul_le_mul_of_nonneg_right h hv)
  have hs' : |∑ i ∈ s, a i * g i| ^ 2 ≤ (C * √(∑ i ∈ s, b i * g i^2))^2 := by
    rw [sq_abs, mul_pow, Real.sq_sqrt hv]
    exact hs
  have ha := le_of_sq_le_sq hs' (mul_nonneg hc (sqrt_nonneg _))
  rw [abs_div, abs_of_pos (add_pos_of_nonneg_of_pos (sqrt_nonneg _) he)]
  exact (div_le_iff₀ (add_pos_of_nonneg_of_pos (sqrt_nonneg _) he)).mpr
    (ha.trans (mul_le_mul_of_nonneg_left (le_add_of_nonneg_right he.le) hc))

/-- A real proposal at weight 1 under either experimental learning rate,
   with room left for an auxiliary error of at most 9e-5. -/
theorem adam_cell {u η δ : ℝ} (hu : |u| ≤ 608/100)
    (he : 0 ≤ η) (hr : η ≤ 3/10000) (hd : |δ| ≤ 9/100000) :
    (511/512:ℝ) < 1 - η * (1/10 + u) + δ ∧
    1 - η * (1/10 + u) + δ < 257/256 := by
  have h1 := mul_le_mul_of_nonneg_left (abs_le.mp hu).2 he
  have h2 := mul_le_mul_of_nonneg_left (abs_le.mp hu).1 he
  constructor <;> linarith [(abs_le.mp hd).1, (abs_le.mp hd).2]

/-- For uncertain coordinates and signed gate weights, a dot product lies
    between the sums of the lower and upper product endpoints. The error
    in the computed dot product is a hypothesis, independent of the cast. -/
theorem dot_interval (s : Finset ι) (w l x h : ι → ℝ)
    (hx : ∀ i ∈ s, l i ≤ x i ∧ x i ≤ h i)
    {e y : ℝ} (he : |y - ∑ i ∈ s, w i * x i| ≤ e) :
    (∑ i ∈ s, min (w i * l i) (w i * h i)) - e ≤ y ∧
    y ≤ (∑ i ∈ s, max (w i * l i) (w i * h i)) + e := by
  have pair (i : ι) (hi : i ∈ s) :
      min (w i * l i) (w i * h i) ≤ w i * x i ∧
      w i * x i ≤ max (w i * l i) (w i * h i) := by
    rcases le_total 0 (w i) with hw | hw
    · exact ⟨(min_le_left _ _).trans (mul_le_mul_of_nonneg_left (hx i hi).1 hw),
          (mul_le_mul_of_nonneg_left (hx i hi).2 hw).trans (le_max_right _ _)⟩
    · exact ⟨(min_le_right _ _).trans (mul_le_mul_of_nonpos_left (hx i hi).2 hw),
          (mul_le_mul_of_nonpos_left (hx i hi).1 hw).trans (le_max_left _ _)⟩
  have lower := sum_le_sum fun i hi => (pair i hi).1
  have upper := sum_le_sum fun i hi => (pair i hi).2
  constructor <;> linarith [(abs_le.mp he).1, (abs_le.mp he).2]

theorem separated {x y upperY lowerX : ℝ}
    (hx : lowerX ≤ x) (hy : y ≤ upperY) (hgap : upperY < lowerX) : y < x :=
  lt_of_le_of_lt hy (lt_of_lt_of_le hgap hx)

end Precision
#print axioms Precision.rms_cast_gap
#print axioms Precision.rotary_pair
#print axioms Precision.rotary_exact
#print axioms Precision.rotary_stored
#print axioms Precision.gap_guard
#print axioms Precision.cutoff_guard
#print axioms Precision.adaptive_bound
#print axioms Precision.adam_cell
#print axioms Precision.dot_interval
#print axioms Precision.separated
