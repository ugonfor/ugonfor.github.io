/-
  From FP32 words to the angle between hard-label cross-entropy gradients

  Lean 4.24.0 and mathlib v4.24.0. From a checkout of mathlib4:
    lake exe cache get
    lake env lean /absolute/path/GradientAngle.lean

  Entry points in namespace GradientAngle.BF16:
    round_nearest_even    bit algorithm, nearest value and ties-to-even
    power_cast            error ≤ L/512 for L = 2^k, −125 ≤ k ≤ 127
    cast_error, cast_sharp     exact worst-case absolute error 1/16 for L = 32
    fp32_bf16_ce          original FP32 words through BF16 and back to FP32,
                          then real CE gradients and mathlib's Euclidean angle
    fp32_bf16_ce_witness  rank-preserving three-class example from raw words
    finite_peak           45-degree fallback for finite inputs and outputs
    return_from_bits      the separate conversion of FP32 gradient words
    two_casts             both conversions with an explicit CE kernel residual

  None is the label. Some i enumerates its alternatives. Angles are in radians.
  The two CE gradients are evaluated at the two sets of logits. The cast itself
  is discontinuous and is not differentiated. The per-token proofs do not
  certify a physical kernel, a batch update or an optimizer.
  Only mathlib imports are required. The last lines report the axiom dependencies.
-/

import Mathlib.Analysis.SpecialFunctions.Trigonometric.Arctan
import Mathlib.Analysis.SpecialFunctions.Trigonometric.Inverse
import Mathlib.Analysis.SpecialFunctions.Trigonometric.Bounds
import Mathlib.Analysis.Real.Pi.Bounds
import Mathlib.Analysis.SpecialFunctions.Log.Basic
import Mathlib.Analysis.SpecialFunctions.ExpDeriv
import Mathlib.Tactic.Linarith
import Mathlib.Tactic.FieldSimp
import Mathlib.Tactic.Ring
import Mathlib.Tactic.GCongr
import Mathlib.Tactic.NormNum
import Mathlib.Tactic.Positivity
import Mathlib.Analysis.Calculus.Gradient.Basic
import Mathlib.Analysis.InnerProductSpace.PiL2
import Mathlib.Geometry.Euclidean.Angle.Unoriented.Basic

noncomputable section
namespace GradientAngle
open Real Finset
variable {ι : Type*} [Fintype ι]

/-- K = exp(D / 2), so this factor equals tanh(D / 4). -/
def factor (K : ℝ) := (K - 1) / (K + 1)

lemma factor_nonneg {k : ℝ} (hk : 1 ≤ k) : 0 ≤ factor k :=
  div_nonneg (sub_nonneg.mpr hk) (by linarith)

-- Opposite relative deviations. This is the only scalar extremum we need.
lemma opp {a b k : ℝ} (ha : 0 ≤ a) (hb : 0 ≤ b) (ha1 : a ≤ 1) (hb1 : b ≤ 1)
    (hk : 1 ≤ k) (h : (1+a)*(1+b) ≤ k^2*((1-a)*(1-b))) :
    a * b ≤ (factor k)^2 := by
  let x := √(a*b)
  have hx : 0 ≤ x := Real.sqrt_nonneg _
  have hx2 : x^2 = a*b := Real.sq_sqrt (mul_nonneg ha hb)
  have hx1 : x ≤ 1 := by
    apply le_of_sq_le_sq _ zero_le_one
    nlinarith [mul_nonneg ha (sub_nonneg.mpr hb1)]
  have hsum : 2*x ≤ a+b := by
    apply le_of_sq_le_sq _ (add_nonneg ha hb)
    nlinarith [sq_nonneg (a-b)]
  have h₁ : (1+x)^2 ≤ (1+a)*(1+b) := by nlinarith
  have h₂ : (1-a)*(1-b) ≤ (1-x)^2 := by nlinarith
  have h₃ : 1+x ≤ k*(1-x) := by
    apply le_of_sq_le_sq _ (mul_nonneg (by linarith) (by linarith))
    rw [mul_pow]
    exact h₁.trans (h.trans (mul_le_mul_of_nonneg_left h₂ (sq_nonneg _)))
  have h₄ : x ≤ factor k := by
    unfold factor
    apply (le_div_iff₀ (by linarith : 0 < k+1)).mpr
    nlinarith
  rw [← hx2]
  exact pow_le_pow_left₀ hx h₄ 2

lemma opp_scaled {x y a b k : ℝ} (ha : 0 < a) (hb : 0 < b)
    (hx : 0 ≤ x) (hy : 0 ≤ y) (hxa : x ≤ a) (hyb : y ≤ b)
    (hk : 1 ≤ k) (h : (a+x)*(b+y) ≤ k^2*((a-x)*(b-y))) :
    x*y ≤ (factor k)^2 * (a*b) := by
  have H : (1+x/a)*(1+y/b) ≤ k^2*((1-x/a)*(1-y/b)) := by
    field_simp
    linarith
  have H' := opp (div_nonneg hx ha.le) (div_nonneg hy hb.le)
    ((div_le_one ha).mpr hxa) ((div_le_one hb).mpr hyb) hk H
  rw [div_mul_div_comm] at H'
  exact (div_le_iff₀ (mul_pos ha hb)).mp H'

-- Sum a separable bound over ordered pairs.
lemma sum_rect {u v a b : ι → ℝ} {t : ℝ}
    (h : ∀ i j, u i * v j ≤ t * (a i * b j)) :
    (∑ i, u i) * (∑ j, v j) ≤ t * ((∑ i, a i) * (∑ j, b j)) := by
  rw [sum_mul_sum, sum_mul_sum, mul_sum]
  apply sum_le_sum
  intro i _
  rw [mul_sum]
  exact sum_le_sum fun j _ => h i j

lemma aggregate_scalar {p n t a b : ℝ}
    (hp : 0 ≤ p) (hn : 0 ≤ n) (ht : 0 ≤ t) (ha : 0 ≤ a) (hb : 0 ≤ b)
    (hp4 : 4*p ≤ t) (hn4 : 4*n ≤ t) (hpn : p*n ≤ t^2*(a*b)) :
    3*(p+n) ≤ t*(1+(a+b)) := by
  have h : 4*(p*n) ≤ (t*(a+b))^2 := by
    nlinarith only [hpn, mul_nonneg (sq_nonneg t) (sq_nonneg (a-b))]
  rcases le_total p n with hle|hle
  · have h₂ : 2*p ≤ t*(a+b) := by
      apply le_of_sq_le_sq _ (by positivity)
      nlinarith only [h, mul_le_mul_of_nonneg_left hle hp]
    linarith
  · have h₂ : 2*n ≤ t*(a+b) := by
      apply le_of_sq_le_sq _ (by positivity)
      nlinarith only [h, mul_le_mul_of_nonneg_left hle hn]
    linarith

def ss (f : ι → ℝ) := ∑ i, f i ^ 2

lemma ss_nonneg (f : ι → ℝ) : 0 ≤ ss f :=
  sum_nonneg fun _ _ => sq_nonneg _

lemma aggregate {u v a b : ι → ℝ} {t : ℝ}
    (hu : ∀ i, 0 ≤ u i) (hv : ∀ i, 0 ≤ v i)
    (ht : 0 ≤ t) (h : ∀ i j, u i * v j ≤ t * (a i * b j))
    (hm : (∑ i, a i) + (∑ i, b i) = 1)
    (hz : (∑ i, u i) = ∑ i, v i) :
    3*(ss u + ss v) ≤ t * (1 + (ss a + ss b)) := by
  have h4 : 4*((∑ i, a i)*(∑ i, b i)) ≤ 1 := by
    nlinarith only [sq_nonneg ((∑ i, a i) - (∑ i, b i)), congrArg (fun x : ℝ => x^2) hm]
  have hU : 4*(∑ i, u i)^2 ≤ t := by
    have hs := sum_rect h
    rw [← hz, ← sq] at hs
    nlinarith only [hs, mul_le_mul_of_nonneg_left h4 ht]
  apply aggregate_scalar (ss_nonneg u) (ss_nonneg v) ht (ss_nonneg a) (ss_nonneg b)
  · exact le_trans (mul_le_mul_of_nonneg_left (sum_sq_le_sq_sum_of_nonneg (fun i _ => hu i)) (by norm_num : (0:ℝ) ≤ 4)) hU
  · rw [hz] at hU
    exact le_trans (mul_le_mul_of_nonneg_left (sum_sq_le_sq_sum_of_nonneg (fun i _ => hv i)) (by norm_num : (0:ℝ) ≤ 4)) hU
  · unfold ss
    apply sum_rect
    intro i j
    have h2 := pow_le_pow_left₀ (mul_nonneg (hu i) (hv j)) (h i j) 2
    simpa only [mul_pow] using h2

def dot (p q : ι → ℝ) : ℝ := ∑ i, p i * q i

lemma energy {p q : ι → ℝ} {k : ℝ}
    (hp : ∀ i, 0 < p i) (hq : ∀ i, 0 < q i)
    (hp1 : ∑ i, p i = 1) (hq1 : ∑ i, q i = 1)
    (hk : 1 ≤ k) (h : ∀ i j, p i*q j ≤ k^2*(q i*p j)) :
    3 * (ss p + ss q - 2 * dot p q) ≤
      (factor k)^2 * (4 + (ss p + ss q + 2 * dot p q)) := by
  let d := fun i => (p i - q i)/2
  let m := fun i => (p i + q i)/2
  let u := fun i => max (d i) 0
  let v := fun i => max (-d i) 0
  let a := fun i => if 0 ≤ d i then m i else 0
  let b := fun i => if 0 ≤ d i then 0 else m i
  have hm (i) : 0 < m i := by dsimp [m]; linarith [hp i,hq i]
  have hu (i) : 0 ≤ u i := le_max_right _ _
  have hv (i) : 0 ≤ v i := le_max_right _ _
  have ha (i) : 0 ≤ a i := by dsimp [a]; split <;> linarith [hm i]
  have hb (i) : 0 ≤ b i := by dsimp [b]; split <;> linarith [hm i]
  have hj (i j : ι) : u i * v j ≤ (factor k)^2 * (a i * b j) := by
    by_cases hi : 0 ≤ d i
    · by_cases h' : 0 ≤ d j
      · have hvj : v j = 0 := max_eq_right (neg_nonpos.mpr h')
        rw [hvj,mul_zero]
        exact mul_nonneg (sq_nonneg _) (mul_nonneg (ha i) (hb j))
      · have hd : 0 ≤ -d j := by linarith
        have hua : u i = d i := max_eq_left hi
        have hvb : v j = -d j := max_eq_left hd
        rw [hua,hvb,show a i = m i by simp [a,hi],show b j = m j by simp [b,h']]
        apply opp_scaled (hm i) (hm j) hi hd _ _ hk
        · dsimp [m,d]
          linarith only [h i j]
        · dsimp [m,d]; linarith [hq i]
        · dsimp [m,d]; linarith [hp j]
    · have hui : u i = 0 := max_eq_right (by linarith)
      rw [hui,zero_mul]
      exact mul_nonneg (sq_nonneg _) (mul_nonneg (ha i) (hb j))
  have hmass : (∑ i, a i) + (∑ i, b i) = 1 := by
    have hid (i) : a i + b i = (p i + q i) * (2:ℝ)⁻¹ := by
      dsimp [a,b,m]; split <;> ring
    rw [← sum_add_distrib]
    simp_rw [hid,← sum_mul,sum_add_distrib,hp1,hq1]
    norm_num
  have hbalance : (∑ i, u i) = ∑ i, v i := by
    have hid (i) : u i - v i = (p i - q i) * (2:ℝ)⁻¹ := by
      dsimp [u,v]
      rcases le_total (d i) 0 with h'|h'
      · rw [max_eq_right h',max_eq_left (neg_nonneg.mpr h')]
        dsimp [d]; ring
      · rw [max_eq_left h',max_eq_right (neg_nonpos.mpr h')]
        dsimp [d]; ring
    apply sub_eq_zero.mp
    rw [← sum_sub_distrib]
    simp_rw [hid,← sum_mul,sum_sub_distrib,hp1,hq1]
    ring
  have hs := aggregate hu hv (sq_nonneg _) hj hmass hbalance
  have hidu (i) : 4 * ((u i)^2 + (v i)^2) = p i^2 + q i^2 - 2 * (p i * q i) := by
    dsimp [u,v]
    rcases le_total (d i) 0 with h'|h'
    · rw [max_eq_right h',max_eq_left (neg_nonneg.mpr h')]
      dsimp [d]; ring
    · rw [max_eq_left h',max_eq_right (neg_nonpos.mpr h')]
      dsimp [d]; ring
  have hida (i) : 4 * ((a i)^2 + (b i)^2) = p i^2 + q i^2 + 2 * (p i * q i) := by
    dsimp [a,b,m]; split <;> ring
  have ss₁ := sum_congr (s₁:=univ) rfl (fun i _ => hidu i)
  have ss₂ := sum_congr (s₁:=univ) rfl (fun i _ => hida i)
  simp only [← mul_sum,sum_sub_distrib,sum_add_distrib] at ss₁ ss₂
  unfold ss dot at *
  rw [← ss₁,← ss₂]
  linarith only [hs]

/-- Angle in radians between (-1,p) and (-1,q). -/
def dirAngle (p q : ι → ℝ) :=
  Real.arccos ((1+dot p q) / √((1+ss p)*(1+ss q)))

def limit (D : ℝ) := 2 * Real.arctan (factor (Real.exp (D/2)) / √3)

lemma trig (t : ℝ) :
    Real.cos (2*Real.arctan (t/√3)) = (3-t^2)/(3+t^2) := by
  rw [Real.cos_two_mul,Real.cos_arctan,div_pow,Real.sq_sqrt (by positivity),
      div_pow,Real.sq_sqrt (by norm_num : (0:ℝ) ≤ 3)]
  field_simp
  ring

lemma bound_of_energy {p q : ι → ℝ} {t : ℝ} (ht : 0 ≤ t) (h0 : 0 ≤ dot p q)
    (h : 3 * (ss p + ss q - 2 * dot p q) ≤
      t^2 * (4 + (ss p + ss q + 2 * dot p q))) :
    dirAngle p q ≤ 2 * Real.arctan (t / √3) := by
  have hp := ss_nonneg p
  have hq := ss_nonneg q
  have hv : 0 < (1+ss p)*(1+ss q) := by positivity
  have H : √((1+ss p)*(1+ss q)) ≤ (2 + ss p + ss q)/2 := by
    apply Real.sqrt_le_iff.mpr
    exact ⟨by positivity, by nlinarith only [sq_nonneg (ss p - ss q)]⟩
  have hθ : Real.cos (2 * Real.arctan (t/√3)) ≤
      (1+dot p q) / √((1+ss p)*(1+ss q)) := by
    rw [trig]
    calc
      _ ≤ (1+dot p q) / ((2 + ss p + ss q)/2) := by
        apply (div_le_div_iff₀ (by positivity) (by positivity)).mpr
        linarith only [h]
      _ ≤ _ := div_le_div_of_nonneg_left (by positivity) (by positivity) H
  have h₁ : 0 ≤ 2 * Real.arctan (t/√3) :=
    mul_nonneg (by norm_num) (Real.arctan_nonneg.mpr (by positivity))
  have h₂ : 2 * Real.arctan (t/√3) ≤ Real.pi := by
    linarith [Real.arctan_lt_pi_div_two (t/√3)]
  have h₃ := Real.arccos_le_arccos hθ
  rw [Real.arccos_cos h₁ h₂] at h₃
  exact h₃

lemma dot_pos {p q : ι → ℝ} (hp : ∀ i, 0 < p i) (hq : ∀ i, 0 < q i) :
    0 ≤ dot p q := sum_nonneg fun i _ => (mul_pos (hp i) (hq i)).le

lemma common_max {p q : ι → ℝ} {r : ι}
    (hp : ∀ i, 0 < p i) (hq : ∀ i, 0 < q i)
    (hp1 : ∑ i, p i = 1) (hq1 : ∑ i, q i = 1)
    (hpmax : ∀ i, p i ≤ p r) (hqmax : ∀ i, q i ≤ q r) :
    dirAngle p q ≤ Real.pi/4 := by
  have haux (f : ι → ℝ) (hf : ∀ i, 0 < f i) (hf1 : ∑ i, f i = 1)
      (hm : ∀ i, f i ≤ f r) : ss f ≤ f r ∧ f r ≤ 1 := by
    constructor
    · calc
        ss f ≤ ∑ i, f i * f r := sum_le_sum fun i _ => by
          rw [sq]; exact mul_le_mul_of_nonneg_left (hm i) (hf i).le
        _ = f r := by rw [← sum_mul,hf1,one_mul]
    · exact (single_le_sum (fun i _ => (hf i).le) (mem_univ r)).trans_eq hf1
  obtain ⟨h₁,h₂⟩ := haux p hp hp1 hpmax
  obtain ⟨h₃,h₄⟩ := haux q hq hq1 hqmax
  have hd : ss p * ss q ≤ dot p q :=
    (mul_le_mul h₁ h₃ (ss_nonneg _) (hp r).le).trans
      (single_le_sum (f:=fun i => p i*q i) (fun i _ => (mul_pos (hp i) (hq i)).le) (mem_univ r))
  have h₅ := mul_nonneg (sub_nonneg.mpr (h₁.trans h₂)) (sub_nonneg.mpr (h₃.trans h₄))
  have hx := dot_pos hp hq
  have hp0 := ss_nonneg p
  have hq0 := ss_nonneg q
  unfold dirAngle
  apply Real.arccos_le_pi_div_four.mpr
  apply (le_div_iff₀ (by positivity)).mpr
  apply le_of_sq_le_sq _ (by positivity)
  rw [mul_pow,div_pow,Real.sq_sqrt (by norm_num : (0:ℝ) ≤ 2),Real.sq_sqrt (by positivity)]
  nlinarith only [hd,h₅,hx,sq_nonneg (dot p q)]

variable [Nonempty ι]

def mass (x : ι → ℝ) := ∑ i, Real.exp (x i)
def soft (x : ι → ℝ) (i : ι) := Real.exp (x i) / mass x

lemma mass_pos (x : ι → ℝ) : 0 < mass x :=
  sum_pos (fun _ _ => Real.exp_pos _) univ_nonempty

lemma soft_pos (x : ι → ℝ) (i : ι) : 0 < soft x i :=
  div_pos (Real.exp_pos _) (mass_pos _)

lemma sum_soft (x : ι → ℝ) : ∑ i, soft x i = 1 := by
  simp only [soft,div_eq_mul_inv,← Finset.sum_mul]
  exact mul_inv_cancel₀ (mass_pos x).ne'

lemma soft_mono {x : ι → ℝ} {i j : ι} (h : x i ≤ x j) : soft x i ≤ soft x j :=
  div_le_div_of_nonneg_right (Real.exp_le_exp.mpr h) (mass_pos _).le

-- D bounds the spread of the perturbation, so the common shift cancels.
lemma soft_cross {x y : ι → ℝ} {D : ℝ}
    (hd : ∀ i j, (x i-y i)-(x j-y j) ≤ D) (i j : ι) :
    soft x i * soft y j ≤ (Real.exp (D/2))^2 * (soft y i * soft x j) := by
  have h : Real.exp (x i) * Real.exp (y j) ≤
      (Real.exp (D/2))^2 * (Real.exp (y i) * Real.exp (x j)) := by
    rw [sq,← Real.exp_add,← Real.exp_add,← Real.exp_add,← Real.exp_add,Real.exp_le_exp]
    linarith only [hd i j]
  have hm := mass_pos x
  have hn := mass_pos y
  unfold soft
  field_simp
  linarith only [h]

theorem soft_angle {x y : ι → ℝ} {D : ℝ} (hD : 0 ≤ D)
    (hd : ∀ i j, (x i-y i)-(x j-y j) ≤ D) :
    dirAngle (soft x) (soft y) ≤ limit D := by
  have hk : 1 ≤ Real.exp (D/2) := Real.one_le_exp_iff.mpr (by linarith)
  exact bound_of_energy (factor_nonneg hk) (dot_pos (soft_pos x) (soft_pos y))
    (energy (soft_pos x) (soft_pos y) (sum_soft x) (sum_soft y) hk (soft_cross hd))

/-- A common largest competitor is enough for the 45-degree bound. -/
theorem peak_angle {x y : ι → ℝ} {i : ι}
    (h : ∀ j, x j ≤ x i) (g : ∀ j, y j ≤ y i) :
    dirAngle (soft x) (soft y) ≤ Real.pi/4 :=
  common_max (soft_pos x) (soft_pos y) (sum_soft x) (sum_soft y)
    (fun j => soft_mono (h j)) (fun j => soft_mono (g j))

-- Separate the target entry from the finite family of competing logits.
structure Vec (ι : Type*) where
  target : ℝ
  rest : ι → ℝ

def ceGrad (a : ℝ) (x : ι → ℝ) : Vec ι :=
  ⟨Real.exp a / (Real.exp a + mass x) - 1,
   fun i => Real.exp (x i) / (Real.exp a + mass x)⟩

def scaled (c : ℝ) (p : ι → ℝ) : Vec ι := ⟨-c, fun i => c*p i⟩

def normSq (v : Vec ι) := v.target^2 + ss v.rest

def angle (u v : Vec ι) := Real.arccos ((u.target*v.target + dot u.rest v.rest) /
    √(normSq u * normSq v))

lemma factor_grad (a : ℝ) (x : ι → ℝ) :
    ∃ c : ℝ, 0 < c ∧ ceGrad a x = scaled c (soft x) := by
  have h := mass_pos x
  have he := Real.exp_pos a
  refine ⟨mass x / (Real.exp a + mass x), by positivity, ?_⟩
  simp only [ceGrad,scaled,soft,Vec.mk.injEq]
  constructor
  · field_simp; ring
  · funext i
    field_simp

omit [Nonempty ι] in
lemma norm_scaled (c : ℝ) (p : ι → ℝ) : normSq (scaled c p) = c^2*(1+ss p) := by
  simp only [normSq,scaled,ss,mul_pow,neg_sq,← mul_sum]
  ring

omit [Nonempty ι] in
lemma scaled_angle {c d : ℝ} (hc : 0 < c) (hd : 0 < d) (p q : ι → ℝ) :
    angle (scaled c p) (scaled d q) = dirAngle p q := by
  have h : dot (scaled c p).rest (scaled d q).rest = (c*d)*dot p q := by
    simp only [dot,scaled,mul_sum]
    apply sum_congr rfl
    intro i _
    ring
  have h₂ : normSq (scaled c p)*normSq (scaled d q) =
      (c*d)^2*((1+ss p)*(1+ss q)) := by
    rw [norm_scaled,norm_scaled]; ring
  unfold angle dirAngle
  rw [h,h₂,Real.sqrt_mul (sq_nonneg _),Real.sqrt_sq (by positivity)]
  simp only [scaled,neg_mul_neg]
  congr 1
  rw [← mul_one_add, mul_div_mul_left _ _ (mul_pos hc hd).ne']

theorem target_cancels (a b : ℝ) (x y : ι → ℝ) :
    angle (ceGrad a x) (ceGrad b y) = dirAngle (soft x) (soft y) := by
  obtain ⟨_,hc,h⟩ := factor_grad a x
  obtain ⟨_,hd,h'⟩ := factor_grad b y
  rw [h,h',scaled_angle hc hd]

theorem hard_label_angle (a b : ℝ) (x y : ι → ℝ) {D : ℝ} (hD : 0 ≤ D)
    (hd : ∀ i j, (x i-y i)-(x j-y j) ≤ D) :
    angle (ceGrad a x) (ceGrad b y) ≤ limit D := by
  rw [target_cancels]
  exact soft_angle hD hd

-- A relative error ball gives a bound in any dimension. This lemma also applies
-- to a full parameter vector after flattening and separating one coordinate.
omit [Nonempty ι] in
lemma norm_nonneg (v : Vec ι) : 0 ≤ normSq v :=
  add_nonneg (sq_nonneg _) (ss_nonneg _)

lemma ball_scalar {A B C r : ℝ}
    (ha : 0 < A) (hb : 0 < B) (hr : 0 ≤ r) (hr1 : r < 1)
    (h : A+B-2*C ≤ r^2*A) :
    Real.arccos (C / √(A*B)) ≤ Real.arcsin r := by
  have hr2 : 0 < 1-r^2 := by nlinarith
  have h₁ : 0 < A*(1-r^2) := mul_pos ha hr2
  have h₂ : A*(1-r^2)+B ≤ 2*C := by linarith
  have hc : 0 < C := by linarith
  have hc2 : (1-r^2)*(A*B) ≤ C^2 := by
    nlinarith only [sq_nonneg (A*(1-r^2)-B),
      pow_le_pow_left₀ (add_nonneg h₁.le hb.le) h₂ 2]
  rw [Real.arcsin_eq_arccos hr]
  apply Real.arccos_le_arccos
  apply (le_div_iff₀ (by positivity)).mpr
  apply le_of_sq_le_sq _ hc.le
  rw [mul_pow,Real.sq_sqrt hr2.le,Real.sq_sqrt (by positivity)]
  exact hc2

def diffSq (u v : Vec ι) :=
  (u.target - v.target)^2 + ∑ i, (u.rest i - v.rest i)^2

omit [Nonempty ι] in
theorem relative_ball (u v : Vec ι) {r : ℝ}
    (hu : 0 < normSq u) (hv : 0 < normSq v)
    (hr : 0 ≤ r) (hr1 : r < 1) (h : diffSq u v ≤ r^2 * normSq u) :
    angle u v ≤ Real.arcsin r := by
  apply ball_scalar hu hv hr hr1
  unfold diffSq normSq ss at h
  unfold normSq ss dot
  simp only [sub_sq, sum_add_distrib, sum_sub_distrib, mul_assoc, ← mul_sum] at h
  linarith only [h]

/-- The competitor masses can be arbitrarily many and arbitrarily small.
    If |yᵢ−xᵢ| ≤ εᵢ, then |exp(yᵢ)−exp(xᵢ)| ≤ exp(xᵢ)(exp(εᵢ)−1). -/
lemma exp_error {a b e : ℝ} (h : |b-a| ≤ e) :
    |Real.exp b - Real.exp a| ≤ Real.exp a*(Real.exp e-1) := by
  have hp := (abs_le.mp h).2
  have hm := (abs_le.mp h).1
  have h₁ := Real.exp_le_exp.mpr (show b ≤ a+e by linarith)
  have h₂ := Real.exp_le_exp.mpr (show a ≤ b+e by linarith)
  rw [Real.exp_add] at h₁ h₂
  apply abs_le.mpr
  constructor
  · rcases le_total a b with h'|h'
    · linarith only [h₁,Real.exp_le_exp.mpr h']
    · have h₃ := mul_nonneg (sub_nonneg.mpr (Real.exp_le_exp.mpr h'))
        (sub_nonneg.mpr (Real.one_le_exp_iff.mpr ((abs_nonneg _).trans h)))
      linarith only [h₂,h₃]
  · linarith only [h₁]

def unnormalized (x : ι → ℝ) : Vec ι := ⟨-mass x,fun i => Real.exp (x i)⟩

lemma unnorm_scaled (x : ι → ℝ) : unnormalized x = scaled (mass x) (soft x) := by
  simp only [unnormalized,scaled,soft,Vec.mk.injEq,true_and]
  funext i
  field_simp [(mass_pos x).ne']

omit [Nonempty ι] in
lemma norm_of_mass (x : ι → ℝ) : (mass x)^2 ≤ normSq (unnormalized x) := by
  simp only [unnormalized,normSq,neg_sq]
  exact le_add_of_nonneg_right (ss_nonneg _)

def cost (x e : ι → ℝ) := ∑ i, Real.exp (x i) * (Real.exp (e i) - 1)

omit [Nonempty ι] in
lemma cost_bound (x y e : ι → ℝ) (h : ∀ i, |y i - x i| ≤ e i) :
    diffSq (unnormalized x) (unnormalized y) ≤ 2 * (cost x e)^2 := by
  let f := fun i => Real.exp (x i) - Real.exp (y i)
  have h₁ : (∑ i, |f i|) ≤ cost x e := by
    apply sum_le_sum
    intro i _
    dsimp [f]; rw [abs_sub_comm]
    exact exp_error (h i)
  have h₂ := pow_le_pow_left₀ (sum_nonneg fun i _ => abs_nonneg (f i)) h₁ 2
  have h₃ : |mass x - mass y| ≤ ∑ i, |f i| := by
    unfold mass
    rw [← sum_sub_distrib]
    exact abs_sum_le_sum_abs _ _
  have h₄ := (pow_le_pow_left₀ (abs_nonneg _) h₃ 2).trans h₂
  rw [sq_abs] at h₄
  have h₅ := (sum_sq_le_sq_sum_of_nonneg (s:=univ) (fun i _ => abs_nonneg (f i))).trans h₂
  simp only [sq_abs,f] at h₅
  simp only [diffSq,unnormalized]
  nlinarith only [h₄,h₅]

theorem weighted_angle (a b : ℝ) (x y e : ι → ℝ) {r : ℝ}
    (hr : 0 ≤ r) (hr1 : r < 1) (h : ∀ i, |y i - x i| ≤ e i)
    (budget : 2 * (cost x e)^2 ≤ r^2 * (mass x)^2) :
    angle (ceGrad a x) (ceGrad b y) ≤ Real.arcsin r := by
  have hx := lt_of_lt_of_le (pow_pos (mass_pos x) 2) (norm_of_mass x)
  have hy := lt_of_lt_of_le (pow_pos (mass_pos y) 2) (norm_of_mass y)
  have H := relative_ball _ _ hx hy hr hr1 ((cost_bound x y e h).trans
      (budget.trans (mul_le_mul_of_nonneg_left (norm_of_mass x) (sq_nonneg _))))
  rw [unnorm_scaled,unnorm_scaled,scaled_angle (mass_pos x) (mass_pos y)] at H
  rw [target_cancels]
  exact H

/-- The form used in the article. -/
theorem limit_tanh (D : ℝ) :
    limit D = 2 * Real.arctan (Real.tanh (D/4) / √3) := by
  have h : Real.exp (D/2) = Real.exp (D/4) * Real.exp (D/4) := by
    rw [← Real.exp_add]; congr 1; ring
  have H : factor (Real.exp (D/2)) = Real.tanh (D/4) := by
    rw [factor,h,Real.tanh_eq_sinh_div_cosh,Real.sinh_eq,Real.cosh_eq,Real.exp_neg]
    have he := Real.exp_pos (D/4)
    field_simp
  rw [limit,H]

theorem limit_32 : limit (1/8) ≤ (207/100) * Real.pi / 180 := by
  have he : Real.exp (1/8/2) ≤ 1.0645 := by
    have h := Real.exp_bound' (x:=1/8/2) (by norm_num) (by norm_num) (n:=4) (by decide)
    apply h.trans
    norm_num [Finset.sum_range_succ, Nat.factorial]
  have hf : factor (Real.exp (1/8/2)) ≤ 0.03125 := by
    unfold factor
    rw [div_le_iff₀ (by positivity)]
    linarith only [he]
  have hh : (1.732:ℝ) ≤ √3 := by
    apply le_of_sq_le_sq _ (by positivity)
    rw [Real.sq_sqrt (by norm_num)]
    norm_num
  have hpos := factor_nonneg (Real.one_le_exp_iff.mpr (by norm_num : (0:ℝ) ≤ 1/8/2))
  have hx : 0 ≤ factor (Real.exp (1/8/2)) / √3 := by positivity
  have ha := Real.le_tan (Real.arctan_nonneg.mpr hx) (Real.arctan_lt_pi_div_two _)
  rw [Real.tan_arctan] at ha
  have hδ := ha.trans (div_le_div₀ (by norm_num : (0:ℝ) ≤ 0.03125) hf (by norm_num : (0:ℝ) < 1.732) hh)
  unfold limit
  linarith only [hδ,Real.pi_gt_d4]

/-- The analytic implication. BF16.store_error below discharges this
    hypothesis at shift 0 directly from the input words. -/
theorem two_degrees (a b : ℝ) (x y : ι → ℝ) (shift : ℝ)
    (h : ∀ i, |y i - x i - shift| ≤ 1/16) :
    angle (ceGrad a x) (ceGrad b y) ≤ (207/100) * Real.pi / 180 := by
  refine le_trans (hard_label_angle a b x y (by norm_num : (0:ℝ) ≤ 1/8) ?_) limit_32
  intro i j
  linarith only [(abs_le.mp (h i)).1,(abs_le.mp (h j)).2]

lemma asin_budget {r x d : ℝ} (hx : 0 < x) (h₁ : x ≤ 1)
    (hr : r ≤ x - x ^ 3 / 4) (hd : x ≤ d * Real.pi / 180) :
    Real.arcsin r ≤ d * Real.pi / 180 := by
  have h := Real.arcsin_le_arcsin (hr.trans (Real.sin_gt_sub_cube hx h₁).le)
  rw [Real.arcsin_sin (by linarith [Real.pi_gt_d4]) (by linarith [Real.pi_gt_d4])] at h
  exact h.trans hd

theorem one_degree : Real.arcsin (1745/100000) ≤ Real.pi / 180 := by
  have h := asin_budget (r:=1745/100000) (x:=3.1415/180) (d:=1)
    (by norm_num) (by norm_num) (by norm_num) (by linarith only [Real.pi_gt_d4])
  simpa only [one_mul] using h

theorem point_172 : Real.arcsin (3/1000) ≤ 0.172 * Real.pi / 180 := by
  apply asin_budget (x:=0.172 * 3.1415 / 180)
  · norm_num
  · norm_num
  · norm_num
  · linarith only [Real.pi_gt_d4]

theorem point_225 : Real.arcsin (1/255) ≤ 0.225 * Real.pi / 180 := by
  apply asin_budget (x:=0.225 * 3.1415 / 180)
  · norm_num
  · norm_num
  · norm_num
  · linarith only [Real.pi_gt_d4]

-- The checked GPU-independent contract for one *return cast* starts with
-- FP32 gradient coordinates, after the loss implementation has produced them.
-- BF16.component_from_bits below establishes the scalar hypothesis.
def component (x y : ℝ) : Prop :=
  |x-y| ≤ max (|x|/256) (1/2^134 : ℝ)

lemma component_sq {x y : ℝ} (h : component x y) :
    (x-y)^2 ≤ x^2/256^2 + (1/2^134 : ℝ)^2 := by
  unfold component at h
  rcases le_max_iff.mp h with h|h
  · have h₂ := pow_le_pow_left₀ (abs_nonneg _) h 2
    rw [sq_abs,div_pow,sq_abs] at h₂
    exact h₂.trans (le_add_of_nonneg_right (sq_nonneg _))
  · rw [← sq_abs]
    exact (pow_le_pow_left₀ (abs_nonneg _) h 2).trans (le_add_of_nonneg_left (by positivity))

omit [Nonempty ι] in
theorem return_cast (u v : Vec ι)
    (hsize : Fintype.card ι + 1 ≤ 65536)
    (hfloor : (1/2^100:ℝ)^2 ≤ normSq u) (hv : 0 < normSq v)
    (ht : component u.target v.target) (h : ∀ i, component (u.rest i) (v.rest i)) :
    angle u v ≤ 0.225 * Real.pi / 180 := by
  have hu : 0 < normSq u := lt_of_lt_of_le (by norm_num) hfloor
  apply le_trans _ point_225
  apply relative_ball _ _ hu hv (by norm_num) (by norm_num)
  have h₂ := sum_le_sum (s:=univ) fun i _ => component_sq (h i)
  simp only [sum_add_distrib,div_eq_mul_inv,← Finset.sum_mul,sum_const,card_univ,nsmul_eq_mul] at h₂
  have hn : (Fintype.card ι : ℝ) + 1 ≤ 65536 := by exact_mod_cast hsize
  unfold diffSq
  unfold normSq ss at hfloor ⊢
  linarith only [component_sq ht, h₂, hfloor, hn]

-- Normalizing by a common row shift makes the proved bounds safe to evaluate
-- with a numerically stable exponential, even for logits in the thousands.
lemma soft_shift (x : ι → ℝ) (c : ℝ) : soft (fun i => x i - c) = soft x := by
  funext i
  simp only [soft,mass,Real.exp_sub,div_eq_mul_inv,← Finset.sum_mul]
  have he := Real.exp_pos c
  have hm := mass_pos x
  unfold mass at hm
  field_simp

theorem weighted_shift (a b : ℝ) (x y e : ι → ℝ) (c d : ℝ) {r : ℝ}
    (hr : 0 ≤ r) (hr1 : r < 1)
    (h : ∀ i, |(y i-d) - (x i-c)| ≤ e i)
    (budget : 2 * (cost (fun i => x i-c) e)^2 ≤ r^2 * (mass (fun i => x i-c))^2) :
    angle (ceGrad a x) (ceGrad b y) ≤ Real.arcsin r := by
  have H := weighted_angle a b (fun i => x i-c) (fun i => y i-d) e hr hr1 h budget
  rw [target_cancels,soft_shift,soft_shift] at H
  rw [target_cancels]
  exact H


-- Check that the vector under study is the true directional derivative
-- of real-valued hard-label cross-entropy at each of the two logit vectors.
-- No derivative of the discontinuous rounding map is asserted.
def ce (a : ℝ) (x : ι → ℝ) := Real.log (Real.exp a + mass x) - a

omit [Nonempty ι] in
lemma line (a r : ℝ) : HasDerivAt (fun t : ℝ => a + t*r) r 0 := by
  simpa only [one_mul] using ((hasDerivAt_id' (0:ℝ)).mul_const r).const_add a

theorem ce_derivative (a r : ℝ) (x v : ι → ℝ) :
    HasDerivAt (fun t => ce (a+t*r) (fun i => x i+t*v i))
      ((ceGrad a x).target*r + dot (ceGrad a x).rest v) 0 := by
  have he (b s : ℝ) :
      HasDerivAt (fun t : ℝ => Real.exp (b+t*s)) (Real.exp b*s) 0 := by
    simpa using (line b s).exp
  have hs : HasDerivAt (fun t : ℝ => ∑ i, Real.exp (x i+t*v i))
      (∑ i, Real.exp (x i)*v i) 0 :=
    HasDerivAt.fun_sum (A := fun i (t:ℝ) => Real.exp (x i+t*v i))
      (fun i _ => he (x i) (v i))
  have hn : Real.exp (a+0*r) + (∑ i, Real.exp (x i+0*v i)) ≠ 0 := by
    simpa only [zero_mul,add_zero] using (add_pos (Real.exp_pos a) (mass_pos x)).ne'
  have h := (((he a r).add hs).log hn).sub (line a r)
  have h₁ : (∑ i, Real.exp (x i) / (Real.exp a + mass x) * v i) =
      (∑ i, Real.exp (x i)*v i) / (Real.exp a + mass x) := by
    simp only [div_mul_eq_mul_div]
    simp only [div_eq_mul_inv,← Finset.sum_mul]
  simp only [ceGrad,dot,h₁]
  simp only [Pi.add_apply,zero_mul,add_zero] at h
  convert h using 1
  unfold mass
  ring

theorem shift_or_target (a b : ℝ) (x : ι → ℝ) (c : ℝ) :
    angle (ceGrad a x) (ceGrad b (fun i => x i-c)) = 0 := by
  rw [target_cancels,soft_shift]
  have H : dot (soft x) (soft x) = ss (soft x) := by simp only [dot,ss,sq]
  have h := ss_nonneg (soft x)
  rw [dirAngle,H,Real.sqrt_mul_self (by linarith),div_self (by linarith),Real.arccos_one]

theorem binary (a b c d : ℝ) :
    angle (ceGrad a (fun _ : Unit => c)) (ceGrad b (fun _ : Unit => d)) = 0 := by
  simpa only [sub_sub_cancel] using shift_or_target a b (fun _ : Unit => c) (c-d)

def binarySlope (d : ℝ) := Real.exp d / (Real.exp d + 1) - 1

lemma binary_target (a b : ℝ) :
    (ceGrad a (fun _ : Unit => b)).target = binarySlope (a-b) := by
  simp only [ceGrad,mass,Fintype.sum_unique,binarySlope,Real.exp_sub]
  have ha := Real.exp_pos a
  have hb := Real.exp_pos b
  field_simp

lemma slope_strict : StrictMono binarySlope := by
  intro a b hab
  unfold binarySlope
  apply sub_lt_sub_right
  apply (div_lt_div_iff₀ (by positivity) (by positivity)).mpr
  linarith only [Real.exp_lt_exp.mpr hab]

def shared (a b c d : ℝ) :=
  ((ceGrad a (fun _ : Unit => b)).target - (ceGrad c (fun _ : Unit => d)).target) / 2

theorem flip :
    shared (16+3/16) 16 (7/32) 0 < 0 ∧
    0 < shared (16+1/4) 16 (7/32) 0 ∧
    shared 0 (-(3/16)) 0 (-(7/32)) < 0 := by
  simp only [shared,binary_target]
  refine ⟨div_neg_of_neg_of_pos (sub_neg.mpr (slope_strict ?_)) (by norm_num),
          div_pos (sub_pos.mpr (slope_strict ?_)) (by norm_num),
          div_neg_of_neg_of_pos (sub_neg.mpr (slope_strict ?_)) (by norm_num)⟩ <;> norm_num

theorem reversed_scalar_angle {a b : ℝ} (ha : a < 0) (hb : 0 < b) :
    Real.arccos (a*b / √(a^2*b^2)) = Real.pi := by
  have h := mul_neg_of_neg_of_pos ha hb
  rw [← mul_pow,Real.sqrt_sq_eq_abs,abs_of_neg h,div_neg,div_self h.ne,Real.arccos_neg_one]


/-- A deterministic nearest rounding cannot reverse a pair. The two inequalities
    are just nearest-point optimality with the other result as a candidate. -/
lemma nearest_order (B : ℝ → ℝ) {s t : ℝ} (h : s ≤ t)
    (hs : (s - B s)^2 ≤ (s - B t)^2) (ht : (t - B t)^2 ≤ (t - B s)^2) :
    B s ≤ B t := by
  rcases h.eq_or_lt with he|hlt
  · rw [he]
  by_contra! hg
  nlinarith only [hs,ht,mul_pos (sub_pos.mpr hlt) (sub_pos.mpr hg)]

theorem peak_ce (a b : ℝ) (x y : ι → ℝ) {i : ι}
    (h : ∀ j, x j ≤ x i) (g : ∀ j, y j ≤ y i) :
    angle (ceGrad a x) (ceGrad b y) ≤ Real.pi/4 := by
  rw [target_cancels]
  exact peak_angle h g

/-- Outward enclosures of the two sums give the degree test used by run.py.
    Both integers use the same scale. Neither floating-point asin nor a rounded
    display value enters the test. -/
theorem certified_one (a b : ℝ) (x y e : ι → ℝ) (c d : ℝ) (A Z : ℕ)
    (h : ∀ i, |(y i-d) - (x i-c)| ≤ e i)
    (upper : cost (fun i => x i-c) e ≤ A / (2^38:ℝ))
    (lower : (Z:ℝ) / 2^38 ≤ mass (fun i => x i-c))
    (check : 2*(100000*A)^2 ≤ (1745*Z)^2) :
    angle (ceGrad a x) (ceGrad b y) ≤ Real.pi / 180 := by
  have hcost : 0 ≤ cost (fun i => x i-c) e := by
    apply sum_nonneg
    intro i _
    exact mul_nonneg (Real.exp_pos _).le
      (sub_nonneg.mpr (Real.one_le_exp_iff.mpr ((abs_nonneg _).trans (h i))))
  have hn : 2*(100000*(A:ℝ))^2 ≤ (1745*(Z:ℝ))^2 := by exact_mod_cast check
  apply le_trans _ one_degree
  apply weighted_shift a b x y e c d (by norm_num) (by norm_num) h
  linarith only [hn,pow_le_pow_left₀ hcost upper 2,
    pow_le_pow_left₀ (by positivity) lower 2]

omit [Nonempty ι] in
theorem certified_parameter (u v : Vec ι) (hu : 0 < normSq u) (hv : 0 < normSq v)
    (h : 1000^2 * diffSq u v ≤ 3^2 * normSq u) :
    angle u v ≤ 0.172 * Real.pi / 180 := by
  apply le_trans _ point_172
  apply relative_ball _ _ hu hv (by norm_num) (by norm_num)
  linarith only [h]


-- Batch gradients for a fixed, untied output projection.
-- τ indexes tokens, κ indexes all classes, η indexes hidden features.
section Projection
variable {τ κ η : Type*} [Fintype τ] [Fintype κ] [Fintype η]

def head (g : τ → κ → ℝ) (h : τ → η → ℝ) (j : κ × η) :=
  ∑ t, g t j.1 * h t j.2

lemma sum_gram (u : τ → κ → ℝ) :
    ss (fun j => ∑ t, u t j) = ∑ s, ∑ t, dot (u s) (u t) := by
  simp only [ss,sq,sum_mul_sum,dot]
  rw [sum_comm]
  exact sum_congr rfl fun _ _ => sum_comm

theorem head_gram (g : τ → κ → ℝ) (h : τ → η → ℝ) :
    ss (head g h) = ∑ s, ∑ t, dot (g s) (g t) * dot (h s) (h t) := by
  unfold head
  rw [sum_gram (fun t (j : κ × η) => g t j.1 * h t j.2)]
  apply sum_congr rfl
  intro s _
  apply sum_congr rfl
  intro t _
  rw [dot,Fintype.sum_prod_type,dot,dot,sum_mul_sum]
  apply sum_congr rfl
  intro x _
  apply sum_congr rfl
  intro y _
  ring

omit [Fintype κ] [Fintype η] in
lemma head_sub (g r : τ → κ → ℝ) (h : τ → η → ℝ) :
    (fun j => head r h j - head g h j) =
    head (fun t i => r t i - g t i) h := by
  funext j
  simp only [head,sub_mul,sum_sub_distrib]

lemma dot_majorant (x y a b : κ → ℝ)
    (hx : ∀ i, |x i| ≤ a i) (hy : ∀ i, |y i| ≤ b i) :
    |dot x y| ≤ dot a b := by
  apply le_trans (abs_sum_le_sum_abs _ _)
  apply sum_le_sum
  intro i _
  rw [abs_mul]
  exact mul_le_mul (hx i) (hy i) (abs_nonneg _) ((abs_nonneg _).trans (hx _))

-- The sign of h_s · h_t is unknown. The difference term uses its absolute
-- value, while the lower bound on the original norm keeps its sign.
theorem head_change (g r D : τ → κ → ℝ) (h : τ → η → ℝ)
    (hd : ∀ t i, |r t i - g t i| ≤ D t i) :
    ss (fun j => head r h j - head g h j) ≤
      ∑ s, ∑ t, dot (D s) (D t) * |dot (h s) (h t)| := by
  rw [head_sub,head_gram]
  apply sum_le_sum
  intro s _
  apply sum_le_sum
  intro t _
  apply le_trans (le_abs_self _)
  rw [abs_mul]
  exact mul_le_mul_of_nonneg_right (dot_majorant _ _ _ _ (hd s) (hd t)) (abs_nonneg _)

-- A sufficient entrywise error bound for the softmax part. w and v are
-- unnormalized exponential weights, with totals S and T. Normalizer error A
-- can be the sum of the per-class error budgets, including the true label.
lemma ratio_error {w v S T a A p d : ℝ} (hw : 0 ≤ w) (hS : 0 < S)
    (hwv : |v-w| ≤ a) (hST : |T-S| ≤ A) (hA : A < S)
    (hp : w / S ≤ p) (hd : (a + p*A) / (S-A) ≤ d) :
    |v/T - w/S| ≤ d := by
  have h₁ : S-A ≤ T := by linarith only [(abs_le.mp hST).1]
  have hT := lt_of_lt_of_le (sub_pos.mpr hA) h₁
  have hwp := div_nonneg hw hS.le
  have h₂ : v/T - w/S = ((v-w)-(w/S)*(T-S))/T := by field_simp; ring
  rw [h₂,abs_div,abs_of_pos hT]
  apply le_trans _ hd
  apply div_le_div₀ (add_nonneg ((abs_nonneg _).trans hwv)
    (mul_nonneg (hwp.trans hp) ((abs_nonneg _).trans hST))) _ (sub_pos.mpr hA) h₁
  apply le_trans (abs_sub _ _)
  rw [abs_mul,abs_of_nonneg hwp]
  exact add_le_add hwv (mul_le_mul hp hST (abs_nonneg _) (hwp.trans hp))


lemma ss_pos_of_change (u v : κ → ℝ) (h : ss (fun i => v i-u i) < ss u) :
    0 < ss v := by
  by_contra! hv
  have h₀ (i) : v i = 0 := by
    have hi : (v i)^2 ≤ ss v :=
      single_le_sum (f:=fun j => (v j)^2) (fun _ _ => sq_nonneg _) (mem_univ i)
    nlinarith only [hi,hv]
  simp only [ss,h₀,zero_sub,neg_sq,lt_self_iff_false] at h

lemma flat_angle (u v : κ → ℝ) {ρ : ℝ} (hu : 0 < ss u)
    (h0 : 0 ≤ ρ) (h1 : ρ < 1) (hd : ss (fun j => v j-u j) ≤ ρ^2 * ss u) :
    Real.arccos (dot u v / √(ss u * ss v)) ≤ Real.arcsin ρ := by
  have hv := ss_pos_of_change u v (hd.trans_lt (mul_lt_of_lt_one_left hu (by nlinarith)))
  apply ball_scalar hu hv h0 h1
  unfold ss at hd
  unfold ss dot
  simp only [sub_sq,sum_add_distrib,sum_sub_distrib,mul_assoc,← mul_sum] at hd
  rw [show (∑ i, u i * v i) = (∑ i, v i * u i) by simp only [mul_comm]]
  linarith only [hd]

/-- A pre-cast check on the whole matrix. N lower-bounds the reference squared
    norm, and E upper-bounds the squared perturbation. Neither uses r in the
    implementation. The hypotheses must hold for every possible r in scope. -/
theorem certified_head (g r D : τ → κ → ℝ) (h : τ → η → ℝ)
    (hd : ∀ t i, |r t i - g t i| ≤ D t i)
    {N E : ℝ} (hn : 0 < N)
    (hl : N ≤ ∑ s, ∑ t, dot (g s) (g t) * dot (h s) (h t))
    (hu : (∑ s, ∑ t, dot (D s) (D t) * |dot (h s) (h t)|) ≤ E)
    (hc : 100000^2 * E ≤ 1745^2 * N) :
    Real.arccos (dot (head g h) (head r h) /
      √(ss (head g h) * ss (head r h))) ≤ Real.pi / 180 := by
  rw [← head_gram] at hl
  apply le_trans _ one_degree
  apply flat_angle _ _ (hn.trans_le hl) (by norm_num) (by norm_num)
  apply (head_change g r D h hd).trans
  linarith only [hu,hc,hl]

end Projection


-- A near-extremal BF16 example with a correct target and no change of rank.
-- The two competitors are adjacent FP32 values at a BF16 midpoint.
def rivals (base gap : ℝ) (i : Bool) : ℝ := if i then base + gap else base
def twoMass (u : ℝ) (i : Bool) : ℝ := if i then (1+u)/2 else (1-u)/2

lemma rival_law (base gap : ℝ) :
    soft (rivals base gap) = twoMass (factor (Real.exp gap)) := by
  have h := soft_shift (rivals base gap) base
  rw [← h]
  have he := Real.exp_pos gap
  funext i
  cases i <;> simp [rivals,soft,twoMass,mass,factor] <;>
    field_simp <;> ring

lemma rival_cos (a b : ℝ) :
    dirAngle (twoMass a) (twoMass b) =
      Real.arccos ((3+a*b)/√((3+a^2)*(3+b^2))) := by
  have h (x : ℝ) : 1+ss (twoMass x) = (3+x^2)/2 := by
    simp [ss,twoMass]; ring
  have hh : 1+dot (twoMass a) (twoMass b) = (3+a*b)/2 := by
    simp [dot,twoMass]; ring
  rw [dirAngle,h,h,hh,div_mul_div_comm,Real.sqrt_div (by positivity)]
  rw [show √((2:ℝ)*2) = 2 by rw [Real.sqrt_mul_self (by positivity)]]
  rw [div_div_div_cancel_right₀ (by norm_num : (2:ℝ) ≠ 0)]

lemma small_factor :
    factor (Real.exp (1/2^19)) ≤ 0.000002 := by
  have h := Real.exp_bound' (x:=1/2^19) (by norm_num) (by norm_num) (n:=2) (by decide)
  norm_num [Finset.sum_range_succ,Nat.factorial] at h
  unfold factor
  rw [div_le_iff₀ (by positivity)]
  linarith only [h]

lemma large_factor :
    0.0624 ≤ factor (Real.exp (1/8)) ∧ factor (Real.exp (1/8)) ≤ 0.063 := by
  have h := abs_le.mp (Real.exp_bound (x:=1/8) (by norm_num) (n:=5) (by decide))
  norm_num [Finset.sum_range_succ,Nat.factorial] at h
  unfold factor
  rw [le_div_iff₀ (by positivity),div_le_iff₀ (by positivity)]
  constructor <;> linarith only [h.1,h.2]

lemma rival_lower {a b : ℝ} (ha : 0 ≤ a) (ha' : a ≤ 0.000002)
    (hb : 0.0624 ≤ b) (hb' : b ≤ 0.063) :
    2.06 * Real.pi / 180 < dirAngle (twoMass a) (twoMass b) := by
  rw [rival_cos]
  have hb₀ : 0 ≤ b := by linarith
  let c := (3+a*b)/√((3+a^2)*(3+b^2))
  have hc : 0 ≤ c := by unfold c; positivity
  have h₁ : (3+a*b)^2 ≤ (3+0.000002*0.063:ℝ)^2 := by
    apply pow_le_pow_left₀ (by positivity) _ 2
    gcongr
  have h₂ : 3*(3+0.0624^2) ≤ (3+a^2)*(3+b^2) := by
    exact mul_le_mul (le_add_of_nonneg_right (sq_nonneg _))
      (add_le_add le_rfl (pow_le_pow_left₀ (by positivity) hb 2))
      (by positivity) (by positivity)
  have h₃ : c^2 < 1 - (2.06 * 3.1416 / 180)^2 := by
    unfold c
    rw [div_pow,Real.sq_sqrt (by positivity),div_lt_iff₀ (by positivity)]
    linarith only [h₁,h₂]
  have h₄ := Real.sin_sq_add_cos_sq (Real.arccos c)
  rw [Real.cos_arccos (by linarith : -1 ≤ c) (by nlinarith)] at h₄
  have h₅ : 2.06 * 3.1416 / 180 < Real.arccos c := by
    nlinarith only [Real.arccos_nonneg c,Real.sin_sq_le_sq (x:=Real.arccos c),h₃,h₄]
  exact lt_trans (by linarith only [Real.pi_lt_d4]) h₅

theorem boundary_witness :
    2.06 * Real.pi / 180 <
      angle (ceGrad 16.25 (rivals 16.0625 (1/2^19))) (ceGrad 16.25 (rivals 16 (1/8))) := by
  rw [target_cancels,rival_law,rival_law]
  exact rival_lower (factor_nonneg (Real.one_le_exp_iff.mpr (by norm_num)))
    small_factor large_factor.1 large_factor.2

end GradientAngle
end

/- Finite words and the bit-level conversion -/
namespace GradientAngle.BF16

/- Each finite binary32 magnitude decodes to an integer times 2⁻¹⁴⁹.
   Exponent zero has no hidden bit. With exponent e ≥ 1 the hidden bit is
   2²³ and the unit in this integer representation is 2^(e-1). -/
def units (n : ℕ) : ℕ :=
  if n / 8388608 = 0 then n % 8388608
  else (8388608 + n % 8388608) * 2 ^ (n / 8388608 - 1)

lemma advance (n k : ℕ) (h : n % 8388608 + k ≤ 8388608) :
    units (n + k) = units n + k * 2 ^ (n / 8388608 - 1) := by
  unfold units
  rcases h.eq_or_lt with he|hl
  · rw [show (n + k) / 8388608 = n / 8388608 + 1 by omega,
        show (n + k) % 8388608 = 0 by omega, if_neg (by omega), add_zero, Nat.add_sub_cancel]
    by_cases hz : n / 8388608 = 0
    · rw [if_pos hz, hz]
      simp only [Nat.zero_sub, pow_zero, mul_one]
      omega
    · rw [if_neg hz]
      have hpow : (2 : ℕ) ^ (n / 8388608) = 2 ^ (n / 8388608 - 1) * 2 := by
        rw [← pow_succ, Nat.sub_add_cancel (by omega)]
      rw [hpow, ← Nat.add_mul, Nat.add_assoc, he]
      ring
  · rw [show (n + k) / 8388608 = n / 8388608 by omega,
        show (n + k) % 8388608 = n % 8388608 + k by omega]
    by_cases hz : n / 8388608 = 0
    · simp [hz]
    · rw [if_neg hz, if_neg hz, ← Nat.add_assoc, Nat.add_mul (_ + _) k]

lemma units_strict : StrictMono units := by
  apply strictMono_nat_of_lt_succ
  intro n
  rw [advance n 1 (by omega), one_mul]
  exact Nat.lt_add_of_pos_right (by positivity)

def spacing (q : ℕ) : ℕ := 2 ^ (q / 128 - 1)

lemma cell (q r : ℕ) (hr : r ≤ 65536) :
    units (q * 65536 + r) = units (q * 65536) + r * spacing q := by
  rw [advance _ r (by omega), show q * 65536 / 8388608 = q / 128 by omega]
  rfl

/-- Binary32 code rounded by adding 0x7fff plus the parity bit, then truncating. -/
def cast (w : BitVec 32) : BitVec 16 :=
  ((w + (((w >>> 16) &&& 1) + 0x7fff)) >>> 16).setWidth 16

def widen (v : BitVec 16) : BitVec 32 := (v.setWidth 32) <<< 16

def mag32 (w : BitVec 32) : ℕ := w.toNat % 2147483648
def mag16 (v : BitVec 16) : ℕ := v.toNat % 32768
def finite32 (w : BitVec 32) := mag32 w < 0x7f800000
def finite16 (v : BitVec 16) := mag16 v < 0x7f80

/-- Unsigned index into the BF16 grid. -/
def rounded (u : ℕ) := (u + ((u / 65536) % 2 + 32767)) / 65536

private lemma word_eval (n : ℕ) (hn : n < 4294967296)
    (h : n % 2147483648 < 0x7f800000) :
    ((n + ((n / 65536 &&& 1) + 32767) % 4294967296) % 4294967296
      / 65536) % 65536 = rounded n := by
  rw [Nat.and_one_is_mod, Nat.mod_eq_of_lt
      (show n / 65536 % 2 + 32767 < 4294967296 by omega)]
  rw [Nat.mod_eq_of_lt (show n + (n / 65536 % 2 + 32767) < 4294967296 by omega)]
  exact Nat.mod_eq_of_lt (by omega)

lemma cast_nat (w : BitVec 32) (h : finite32 w) :
    (cast w).toNat = rounded w.toNat := by
  have hw : w.toNat < 4294967296 := w.isLt
  unfold finite32 mag32 at h
  unfold cast
  rw [BitVec.toNat_setWidth, BitVec.toNat_ushiftRight, BitVec.toNat_add,
      BitVec.toNat_add, BitVec.toNat_and, BitVec.toNat_ushiftRight,
      Nat.shiftRight_eq_div_pow, Nat.shiftRight_eq_div_pow]
  exact word_eval w.toNat hw h

lemma round_sign (n : ℕ) :
    rounded (n + 2147483648) = rounded n + 32768 := by
  unfold rounded
  rw [show (n + 2147483648) / 65536 % 2 = n / 65536 % 2 by omega]
  omega

lemma cast_fields (w : BitVec 32) (h : finite32 w) :
    ((cast w).toNat < 32768 ↔ w.toNat < 2147483648) ∧
    mag16 (cast w) = rounded (mag32 w) := by
  have hw : w.toNat < 4294967296 := w.isLt
  unfold mag16
  rw [cast_nat w h]
  have hr : rounded (mag32 w) < 32768 := by
    unfold finite32 at h
    unfold rounded
    omega
  by_cases hs : w.toNat < 2147483648
  · have hpos : mag32 w = w.toNat := Nat.mod_eq_of_lt hs
    rw [hpos] at hr ⊢
    exact ⟨iff_of_true hr hs, Nat.mod_eq_of_lt hr⟩
  · have hneg : rounded w.toNat = rounded (mag32 w) + 32768 := by
      rw [← round_sign]
      congr 1
      unfold mag32
      omega
    rw [hneg]
    omega

lemma widen_nat (v : BitVec 16) : (widen v).toNat = v.toNat * 65536 := by
  have hv : v.toNat < 65536 := v.isLt
  unfold widen
  rw [BitVec.toNat_shiftLeft, BitVec.toNat_setWidth, Nat.shiftLeft_eq]
  change (v.toNat % 4294967296 * 65536) % 4294967296 = _
  omega

end GradientAngle.BF16

/- Signed real values, subnormals and exact widening -/
namespace GradientAngle.BF16

def bfUnits (n : ℕ) : ℕ :=
  if n / 128 = 0 then n % 128
  else (128 + n % 128) * 2 ^ (n / 128 - 1)

/-- Widening a BF16 magnitude appends 16 zeros to its bit pattern.
    The unit changes from 2^(-133) to 2^(-149). -/
lemma units_wide (n : ℕ) : units (n * 65536) = bfUnits n * 65536 := by
  unfold units bfUnits
  rw [show n * 65536 / 8388608 = n / 128 by omega,
      show n * 65536 % 8388608 = n % 128 * 65536 by omega]
  split
  · rfl
  · ring

lemma widen_fields (v : BitVec 16) :
    ((widen v).toNat < 2147483648 ↔ v.toNat < 32768) ∧
    mag32 (widen v) = mag16 v * 65536 := by
  unfold mag32 mag16
  rw [widen_nat]
  omega

lemma finite_widen (v : BitVec 16) : finite32 (widen v) ↔ finite16 v := by
  unfold finite32 finite16
  rw [(widen_fields v).2]
  omega

/-- Absolute value of a binary32 word of magnitude n, in real units. -/
noncomputable def size (n : ℕ) : ℝ := (units n : ℝ) / 2^149

/-- Real interpretations on finite words. No meaning for NaNs or infinity
    is used. Both signs of zero decode to the real number zero. -/
noncomputable def value32 (w : BitVec 32) : ℝ :=
  if w.toNat < 2147483648 then size (mag32 w) else -size (mag32 w)

noncomputable def value16 (v : BitVec 16) : ℝ :=
  let m := (bfUnits (mag16 v) : ℝ) / 2^133
  if v.toNat < 32768 then m else -m

lemma size_nonneg (n : ℕ) : 0 ≤ size n := by
  unfold size
  positivity

lemma size_strict : StrictMono size := by
  intro a b hab
  exact div_lt_div_of_pos_right (Nat.cast_lt.mpr (units_strict hab)) (by positivity)

lemma abs32 (w : BitVec 32) : |value32 w| = size (mag32 w) := by
  unfold value32
  split <;> simp only [abs_neg, abs_of_nonneg (size_nonneg _)]

lemma widen_exact (v : BitVec 16) : value32 (widen v) = value16 v := by
  have h : size (mag16 v * 65536) = (bfUnits (mag16 v) : ℝ) / 2^133 := by
    rw [size, units_wide, Nat.cast_mul]
    norm_num
    ring
  unfold value32 value16
  simp only [(widen_fields v).1, (widen_fields v).2, h]

lemma abs16 (v : BitVec 16) : |value16 v| = size (mag16 v * 65536) := by
  rw [← widen_exact, abs32, (widen_fields v).2]

lemma size_32 : size 0x42000000 = 32 := by
  norm_num [size, units]

lemma range32_iff (w : BitVec 32) :
    |value32 w| ≤ 32 ↔ mag32 w ≤ 0x42000000 := by
  rw [abs32, ← size_32, size_strict.le_iff_le]

lemma rounded_choice (u : ℕ) :
    (rounded u = u / 65536 ∧ u % 65536 ≤ 32768) ∨
    (rounded u = u / 65536 + 1 ∧ 32768 ≤ u % 65536) := by
  unfold rounded
  omega

lemma midpoint_even (u : ℕ) (h : u % 65536 = 32768) : rounded u % 2 = 0 := by
  have parity : u / 65536 % 2 = 0 ∨ u / 65536 % 2 = 1 := by omega
  unfold rounded
  rcases parity with hp | hp <;> rw [hp] <;> omega

lemma rounded_range {u : ℕ} (h : u ≤ 0x42000000) : rounded u ≤ 0x4200 := by
  unfold rounded
  omega

lemma finite_cast (w : BitVec 32) (hw : finite32 w) (h : |value32 w| ≤ 32) :
    finite16 (cast w) := by
  have hr := rounded_range ((range32_iff w).mp h)
  unfold finite16
  rw [(cast_fields w hw).2]
  omega

end GradientAngle.BF16

/- Distances to the two neighboring representable numbers -/
namespace GradientAngle.BF16

/-- One binary32 step at the left endpoint of BF16 interval q. -/
noncomputable def step (q : ℕ) : ℝ := (spacing q : ℝ) / 2^149

lemma step_pos (q : ℕ) : 0 < step q := by
  unfold step spacing
  positivity

lemma size_cell (q r : ℕ) (hr : r ≤ 65536) :
    size (q * 65536 + r) = size (q * 65536) + r * step q := by
  unfold size step
  rw [cell q r hr, Nat.cast_add, Nat.cast_mul, add_div, mul_div_assoc]

lemma offsets (u : ℕ) : let q := u / 65536
    |size (q * 65536) - size u| = ((u % 65536 : ℕ) : ℝ) * step q ∧
    |size ((q + 1) * 65536) - size u| = ((65536 - u % 65536 : ℕ) : ℝ) * step q := by
  intro q
  have eq : size u = size (q * 65536) + ((u % 65536 : ℕ) : ℝ) * step q := by
    rw [← size_cell q _ (by omega)]
    congr 1
    unfold q
    omega
  have top : size ((q+1)*65536) = size (q*65536) + (65536:ℝ) * step q := by
    rw [Nat.add_mul, one_mul, size_cell q 65536 le_rfl]
    norm_num
  have lo : size (q * 65536) ≤ size u :=
    size_strict.monotone (by unfold q; omega)
  have hi : size u ≤ size ((q + 1) * 65536) :=
    size_strict.monotone (by unfold q; omega)
  rw [abs_of_nonpos (sub_nonpos.mpr lo), abs_of_nonneg (sub_nonneg.mpr hi),
      Nat.cast_sub (by omega : u % 65536 ≤ 65536), eq, top]
  norm_num
  ring

/-- Exact magnitude error, measured in binary32 steps. -/
def distanceSteps (u : ℕ) := min (u % 65536) (65536 - u % 65536)

lemma grid_error (u : ℕ) :
    |size (rounded u * 65536) - size u| = (distanceSteps u : ℝ) * step (u / 65536) := by
  unfold distanceSteps
  rcases rounded_choice u with ⟨he,h⟩|⟨he,h⟩
  · rw [he, min_eq_left (by omega)]
    exact (offsets u).1
  · rw [he, min_eq_right (by omega)]
    exact (offsets u).2

lemma closest (u p : ℕ) :
    |size (rounded u * 65536) - size u| ≤ |size (p * 65536) - size u| := by
  rw [grid_error]
  have hs := (step_pos (u / 65536)).le
  rcases le_or_gt p (u / 65536) with h|h
  · calc
      _ ≤ ((u % 65536 : ℕ) : ℝ) * step (u / 65536) :=
        mul_le_mul_of_nonneg_right (Nat.cast_le.mpr (min_le_left _ _)) hs
      _ = _ := (offsets u).1.symm
      _ ≤ _ := by
        have h₁ := size_strict.monotone (show p * 65536 ≤ u / 65536 * 65536 by omega)
        have h₂ := size_strict.monotone (Nat.div_mul_le_self u 65536)
        rw [abs_of_nonpos (sub_nonpos.mpr h₂),abs_of_nonpos (sub_nonpos.mpr (h₁.trans h₂))]
        linarith only [h₁]
  · calc
      _ ≤ ((65536 - u % 65536 : ℕ) : ℝ) * step (u / 65536) :=
        mul_le_mul_of_nonneg_right (Nat.cast_le.mpr (min_le_right _ _)) hs
      _ = _ := (offsets u).2.symm
      _ ≤ _ := by
        have h₁ := size_strict.monotone (show (u / 65536 + 1) * 65536 ≤ p * 65536 by omega)
        have h₂ := size_strict.monotone (show u ≤ (u / 65536 + 1) * 65536 by omega)
        rw [abs_of_nonneg (sub_nonneg.mpr h₂),abs_of_nonneg (sub_nonneg.mpr (h₂.trans h₁))]
        linarith only [h₁]

lemma cast_dist (w : BitVec 32) (hw : finite32 w) :
    |value16 (cast w) - value32 w| =
      |size (rounded (mag32 w) * 65536) - size (mag32 w)| := by
  rw [← widen_exact]
  obtain ⟨hs, hm⟩ := cast_fields w hw
  obtain ⟨hs',hm'⟩ := widen_fields (cast w)
  unfold value32
  simp only [hs', hs, hm', hm]
  split
  · rfl
  · rw [neg_sub_neg, abs_sub_comm]

/-- The actual bits preserve sign, choose an even word at each midpoint,
    and minimize absolute error over all finite BF16 alternatives. -/
theorem round_nearest_even (w : BitVec 32) (hw : finite32 w) (hr : |value32 w| ≤ 32) :
    finite16 (cast w) ∧
    ((cast w).toNat < 32768 ↔ w.toNat < 2147483648) ∧
    (w.toNat % 65536 = 32768 → (cast w).toNat % 2 = 0) ∧
    ∀ v : BitVec 16, finite16 v →
      |value16 (cast w) - value32 w| ≤ |value16 v - value32 w| := by
  refine ⟨finite_cast w hw hr, (cast_fields w hw).1, ?_, ?_⟩
  · rw [cast_nat w hw]
    exact midpoint_even _
  · intro v _
    refine le_trans ?_ (abs_abs_sub_abs_le_abs_sub (value16 v) (value32 w))
    rw [abs16, abs32, cast_dist w hw]
    exact closest _ _

end GradientAngle.BF16

/- Absolute error on powers of two and the sharp 1/16 example -/
namespace GradientAngle.BF16

/-- Power-of-two envelope. For k = 0,...,252 the radius runs from
    2^(-125) through 2^127. The essay's radius 32 is k = 130. -/
noncomputable def radius (k : ℕ) : ℝ := (2 : ℝ)^k / 2^125

lemma size_power (k : ℕ) : size ((k + 2) * 8388608) = radius k := by
  have hq : ((k+2)*8388608) / 8388608 = k+2 := by omega
  have hr : ((k+2)*8388608) % 8388608 = 0 := by omega
  rw [size, units, hq, hr, if_neg (by omega : k+2 ≠ 0),
      show k+2-1 = k+1 by omega, pow_succ, radius]
  push_cast
  ring

lemma distanceSteps_le (u : ℕ) : distanceSteps u ≤ 32768 := by
  unfold distanceSteps
  omega

lemma grid_bound (k u : ℕ) (h : u ≤ (k + 2) * 8388608) :
    |size (rounded u * 65536) - size u| ≤ radius k / 512 := by
  rcases h.eq_or_lt with he|hl
  · have heq : rounded u * 65536 = u := by unfold rounded; omega
    rw [heq, sub_self, abs_zero, radius]
    positivity
  · have hs : spacing (u / 65536) ≤ 2 ^ k :=
      Nat.pow_le_pow_right (by decide) (by omega)
    rw [grid_error,step,radius]
    calc
      _ ≤ (32768:ℝ) * (2^k / 2^149) := by
        apply mul_le_mul _ _ (by positivity) (by positivity)
        · exact_mod_cast distanceSteps_le u
        · apply div_le_div_of_nonneg_right _ (by positivity)
          exact_mod_cast hs
      _ = _ := by ring

theorem power_cast (w : BitVec 32) (hw : finite32 w) (k : ℕ) (hk : k ≤ 252)
    (hr : |value32 w| ≤ radius k) :
    finite16 (cast w) ∧ |value16 (cast w) - value32 w| ≤ radius k / 512 := by
  rw [abs32, ← size_power, size_strict.le_iff_le] at hr
  constructor
  · unfold finite16
    rw [(cast_fields w hw).2]
    unfold rounded
    omega
  · rw [cast_dist w hw]
    exact grid_bound k _ hr

/-- The absolute error bound used in the experiment, derived from the bits. -/
theorem cast_error (w : BitVec 32) (hw : finite32 w) (hr : |value32 w| ≤ 32) :
    |value16 (cast w) - value32 w| ≤ 1/16 := by
  have h : radius 130 = 32 := by norm_num [radius]
  have hm := (power_cast w hw 130 (by decide) (hr.trans_eq h.symm)).2
  rw [h] at hm
  exact hm.trans_eq (by norm_num)

theorem store_error (w : BitVec 32) (hw : finite32 w) (hr : |value32 w| ≤ 32) :
    |value32 (widen (cast w)) - value32 w| ≤ 1/16 := by
  rw [widen_exact]
  exact cast_error w hw hr

/-- At -31.9375 the nearest-even rule carries into the next exponent.
    Both the exact result and attainment of 1/16 are kernel checked. -/
theorem cast_sharp :
    let w : BitVec 32 := 0xc1ff8000
    finite32 w ∧ |value32 w| ≤ 32 ∧ cast w = 0xc200 ∧
      value32 w = -31.9375 ∧ value16 (cast w) = -32 ∧
      |value16 (cast w) - value32 w| = 1/16 := by
  intro w
  have hw : finite32 w := by unfold finite32 w; decide
  have hb : cast w = 0xc200 := by unfold w; decide
  have h₁ : value32 w = -31.9375 := by
    unfold value32
    rw [if_neg (by unfold w; decide), show mag32 w = 0x41ff8000 by unfold w; decide]
    norm_num [size,units]
  have h₂ : value16 (cast w) = -32 := by
    rw [hb, ← widen_exact]
    unfold value32
    rw [if_neg (by decide), show mag32 (widen 0xc200) = 0x42000000 by decide, size_32]
  exact ⟨hw, by rw [h₁]; norm_num, hb, h₁, h₂, by rw [h₁,h₂]; norm_num⟩

end GradientAngle.BF16

/- Composing the bit error with the logit-angle inequality -/
noncomputable section
namespace GradientAngle.BF16

/- Slot none is the hard label. Slot some i denotes competitor i. -/
variable {ι : Type*} [Fintype ι] [Nonempty ι]

def original (row : Option ι → BitVec 32) (j : Option ι) : ℝ :=
  value32 (row j)

def stored (row : Option ι → BitVec 32) (j : Option ι) : ℝ :=
  value32 (widen (cast (row j)))

def grad (z : Option ι → ℝ) : Vec ι :=
  ceGrad (z none) (fun i => z (some i))

/-- The dot product with g gives the exact derivative of cross-entropy
    in every direction, evaluated at z. The cast is between evaluations. -/
def IsCEGradient (z : Option ι → ℝ) (g : Vec ι) : Prop :=
  ∀ (r : ℝ) (v : ι → ℝ),
    HasDerivAt (fun t : ℝ => ce (z none + t * r) (fun i => z (some i) + t * v i))
      (g.target * r + dot g.rest v) 0

lemma gradient_spec (z : Option ι → ℝ) : IsCEGradient z (grad z) ∧ 0 < normSq (grad z) := by
  constructor
  · intro r v
    exact ce_derivative (z none) r (fun i => z (some i)) v
  · obtain ⟨c,hc,he⟩ := factor_grad (z none) (fun i => z (some i))
    unfold grad
    rw [he, norm_scaled]
    exact mul_pos (pow_pos hc 2) (add_pos_of_pos_of_nonneg zero_lt_one (ss_nonneg _))

/-- General power-of-two bound. D = radius / 256 is an upper bound
    on the spread of the errors among the competing classes. -/
theorem power_angle (row : Option ι → BitVec 32)
    (k : ℕ) (hk : k ≤ 252) (hf : ∀ j, finite32 (row j))
    (hr : ∀ j, |value32 (row j)| ≤ radius k) :
    (∀ j, finite16 (cast (row j))) ∧
    angle (grad (original row)) (grad (stored row)) ≤ limit (radius k / 256) := by
  have h j := power_cast (row j) (hf j) k hk (hr j)
  refine ⟨fun j => (h j).1, ?_⟩
  apply hard_label_angle _ _ _ _ (by unfold radius; positivity)
  intro i j
  simp only [original, stored, widen_exact]
  linarith only [(abs_le.mp (h (some i)).2).1, (abs_le.mp (h (some j)).2).2]

/-- The key composition. There is no assumed scalar error bound. -/
theorem bits_to_angle (row : Option ι → BitVec 32)
    (hf : ∀ j, finite32 (row j)) (hr : ∀ j, |value32 (row j)| ≤ 32) :
    angle (grad (original row)) (grad (stored row)) ≤ (207/100) * Real.pi / 180 := by
  apply two_degrees _ _ _ _ 0
  intro i
  rw [sub_zero]
  exact store_error _ (hf (some i)) (hr (some i))

/-- All coordinates are explicit input words. Both gradients are nonzero
    gradients of real CE. No hypothesis about the rounding error, token
    ranks, gradient or solver output appears in this theorem. -/
theorem end_to_end (row : Option ι → BitVec 32)
    (hf : ∀ j, finite32 (row j)) (hr : ∀ j, |value32 (row j)| ≤ 32) :
    let x := original row
    let y := stored row
    (∀ j, finite16 (cast (row j)) ∧ finite32 (widen (cast (row j)))) ∧
    (IsCEGradient x (grad x) ∧ 0 < normSq (grad x)) ∧
    (IsCEGradient y (grad y) ∧ 0 < normSq (grad y)) ∧
    angle (grad x) (grad y) ≤ (207/100) * Real.pi / 180 := by
  refine ⟨?_, gradient_spec _, gradient_spec _, bits_to_angle row hf hr⟩
  intro j
  have hj := finite_cast _ (hf j) (hr j)
  exact ⟨hj, (finite_widen _).mpr hj⟩

end GradientAngle.BF16
end

/- A raw three-class input that nearly attains the upper bound -/
noncomputable section
namespace GradientAngle.BF16

/-- The high competitor is one binary32 step above a BF16 midpoint.
    The low competitor lies exactly on it. -/
def sample : Option Bool → BitVec 32
  | none       => 0x41820000
  | some true  => 0x41808001
  | some false => 0x41808000

lemma sample_range : (∀ j, finite32 (sample j)) ∧
    ∀ j, |value32 (sample j)| ≤ 32 := by
  constructor
  · rintro (_|(_|_)) <;> unfold finite32 <;> decide
  · intro j
    rw [range32_iff]
    rcases j with _|(_|_) <;> decide

private lemma positive_decode (w : BitVec 32) (n : ℕ)
    (h : w.toNat = n) (hn : n < 2147483648) : value32 w = size n := by
  simp only [value32,mag32,h,if_pos hn,Nat.mod_eq_of_lt hn]

lemma sample_values :
    original sample none = 16.25 ∧
    (fun i => original sample (some i)) = rivals 16.0625 (1/2^19) ∧
    stored sample none = 16.25 ∧
    (fun i => stored sample (some i)) = rivals 16 (1/8) := by
  refine ⟨?_,?_,?_,?_⟩
  · unfold original
    rw [positive_decode _ 0x41820000 (by decide) (by decide)]
    norm_num [size,units]
  · funext i
    cases i
    · unfold original
      rw [positive_decode _ 0x41808000 (by decide) (by decide)]
      norm_num [size,units,rivals]
    · unfold original
      rw [positive_decode _ 0x41808001 (by decide) (by decide)]
      norm_num [size,units,rivals]
  · unfold stored
    rw [positive_decode _ 0x41820000 (by decide) (by decide)]
    norm_num [size,units]
  · funext i
    cases i
    · unfold stored
      rw [positive_decode _ 0x41800000 (by decide) (by decide)]
      norm_num [size,units,rivals]
    · unfold stored
      rw [positive_decode _ 0x41810000 (by decide) (by decide)]
      norm_num [size,units,rivals]

def strictOrder (z : Option Bool → ℝ) : Prop :=
  z (some false) < z (some true) ∧ z (some true) < z none

/-- Full bit-to-angle lower witness and upper guarantee on the same row. -/
theorem ranked_witness :
    strictOrder (original sample) ∧ strictOrder (stored sample) ∧
    2.06 * Real.pi / 180 < angle (grad (original sample)) (grad (stored sample)) ∧
    angle (grad (original sample)) (grad (stored sample)) ≤ 2.07 * Real.pi / 180 := by
  obtain ⟨ha,hx,hb,hy⟩ := sample_values
  have hx' (i : Bool) : original sample (some i) = rivals 16.0625 (1/2^19) i :=
    congrFun hx i
  have hy' (i : Bool) : stored sample (some i) = rivals 16 (1/8) i :=
    congrFun hy i
  refine ⟨?_,?_,?_,?_⟩
  · norm_num [strictOrder,ha,hx',rivals]
  · norm_num [strictOrder,hb,hy',rivals]
  · unfold grad
    rw [ha,hx,hb,hy]
    exact boundary_witness
  · have h := bits_to_angle sample sample_range.1 sample_range.2
    exact h.trans_eq (by norm_num)

end GradientAngle.BF16
end

/- Equivalence to the mathlib gradient and Euclidean angle -/
noncomputable section
namespace GradientAngle.BF16
open InnerProductSpace
open scoped Gradient

variable {ι : Type*} [Fintype ι]

/-- Ordinary real hard-label cross-entropy in Euclidean logit space.
    Slot none is the correct token. -/
abbrev Logits (ι : Type*) [Fintype ι] := EuclideanSpace ℝ (Option ι)

def loss (x : Logits ι) : ℝ := Real.log (∑ j, Real.exp (x j)) - x none

def pack (v : Vec ι) : Logits ι :=
  WithLp.toLp 2 (fun j => match j with | none => v.target | some i => v.rest i)

lemma inner_pack (g : Vec ι) (v : Logits ι) :
    inner ℝ (pack g) v = g.target * v none + dot g.rest (fun i => v (some i)) := by
  rw [PiLp.inner_apply, Fintype.sum_option]
  simp only [pack, PiLp.toLp_apply, RCLike.inner_apply, conj_trivial, dot, mul_comm]

lemma pack_norm_sq (g : Vec ι) : ‖pack g‖^2 = normSq g := by
  rw [← real_inner_self_eq_norm_sq, inner_pack]
  simp only [normSq,ss,dot,pack,PiLp.toLp_apply,sq]

lemma pack_angle (g h : Vec ι) :
    InnerProductGeometry.angle (pack g) (pack h) = angle g h := by
  rw [InnerProductGeometry.angle, angle, inner_pack, ← pack_norm_sq,
    ← pack_norm_sq, Real.sqrt_mul (sq_nonneg _),
    Real.sqrt_sq (_root_.norm_nonneg (pack g)), Real.sqrt_sq (_root_.norm_nonneg (pack h))]
  rfl

lemma loss_diff (z : Logits ι) : DifferentiableAt ℝ loss z := by
  have coord (j : Option ι) : DifferentiableAt ℝ (fun x : Logits ι => x j) z :=
    (EuclideanSpace.proj (𝕜 := ℝ) j).differentiableAt
  have hs : DifferentiableAt ℝ (fun x : Logits ι => ∑ j, Real.exp (x j)) z :=
    DifferentiableAt.fun_sum (A := fun j (x : Logits ι) => Real.exp (x j))
      (fun j _ => (coord j).exp)
  have hp : 0 < ∑ j, Real.exp (z j) :=
    Finset.sum_pos (fun _ _ => Real.exp_pos _) Finset.univ_nonempty
  exact (hs.log hp.ne').sub (coord none)

variable [Nonempty ι]

theorem loss_gradient (z : Logits ι) :
    HasGradientAt loss (pack (grad z)) z := by
  have he : fderiv ℝ loss z = toDual ℝ (Logits ι) (pack (grad z)) := by
    apply ContinuousLinearMap.ext
    intro v
    have hv : HasDerivAt (fun t : ℝ => z + t • v) v 0 := by
      simpa only [one_smul] using ((hasDerivAt_id' (0:ℝ)).smul_const v).const_add z
    have h := (loss_diff z).hasFDerivAt.comp_hasDerivAt_of_eq 0 hv (by simp)
    rw [toDual_apply, inner_pack]
    apply h.unique
    have h' := (gradient_spec z).1 (v none) (fun i => v (some i))
    simpa only [Function.comp_def, loss, Fintype.sum_option, PiLp.add_apply, PiLp.smul_apply,
      smul_eq_mul, ce, mass] using h'
  rw [hasGradientAt_iff_hasFDerivAt, ← he]
  exact (loss_diff z).hasFDerivAt

lemma gradient_ne_zero (z : Logits ι) : ∇ loss z ≠ 0 := by
  rw [(loss_gradient z).gradient]
  intro hz
  have hp := (gradient_spec z).2
  rw [← pack_norm_sq, hz, norm_zero] at hp
  norm_num at hp

theorem angle_identity (x y : Option ι → ℝ) :
    InnerProductGeometry.angle (∇ loss (WithLp.toLp 2 x)) (∇ loss (WithLp.toLp 2 y)) =
      angle (grad x) (grad y) := by
  rw [(loss_gradient _).gradient, (loss_gradient _).gradient, pack_angle]
  rfl

end GradientAngle.BF16
end

/- Main result and its lower witness -/
noncomputable section
namespace GradientAngle.BF16
open scoped Gradient
variable {ι : Type*} [Fintype ι] [Nonempty ι]

/-- Direct FP32 to BF16 storage to exact hard-label CE gradients. This
    statement uses mathlib's Fréchet gradient and its Euclidean angle.
    There is a single rounding point. The return cast is out of scope. -/
theorem fp32_bf16_ce (row : Option ι → BitVec 32)
    (hf : ∀ j, finite32 (row j)) (hr : ∀ j, |value32 (row j)| ≤ 32) :
    let x : Logits ι := WithLp.toLp 2 (original row)
    let y : Logits ι := WithLp.toLp 2 (stored row)
    (∀ j, finite16 (cast (row j)) ∧ finite32 (widen (cast (row j)))) ∧
    HasGradientAt loss (∇ loss x) x ∧ HasGradientAt loss (∇ loss y) y ∧
    ∇ loss x ≠ 0 ∧ ∇ loss y ≠ 0 ∧
    InnerProductGeometry.angle (∇ loss x) (∇ loss y) ≤ (207/100) * Real.pi / 180 := by
  obtain ⟨hd, _, _, ha⟩ := end_to_end row hf hr
  exact ⟨hd, (loss_diff _).hasGradientAt, (loss_diff _).hasGradientAt,
    gradient_ne_zero _, gradient_ne_zero _, (angle_identity _ _).trans_le ha⟩

theorem fp32_bf16_ce_witness :
    let x : Logits Bool := WithLp.toLp 2 (original sample)
    let y : Logits Bool := WithLp.toLp 2 (stored sample)
    (∀ j, finite32 (sample j) ∧ |value32 (sample j)| ≤ 32) ∧
    strictOrder (original sample) ∧ strictOrder (stored sample) ∧
    2.06 * Real.pi / 180 < InnerProductGeometry.angle (∇ loss x) (∇ loss y) ∧
    InnerProductGeometry.angle (∇ loss x) (∇ loss y) ≤ 2.07 * Real.pi / 180 := by
  intro x y
  rw [show InnerProductGeometry.angle (∇ loss x) (∇ loss y) =
        angle (grad (original sample)) (grad (stored sample)) from angle_identity _ _]
  exact ⟨fun j => ⟨sample_range.1 j, sample_range.2 j⟩, ranked_witness⟩

end GradientAngle.BF16
end

/- A separate theorem for backward storage -/
noncomputable section
namespace GradientAngle.BF16
open scoped Gradient
open Finset

/-- In the first two exponent bands, use an absolute floor. In a normal
    band, every significand is at least 2²³ in binary32 step units. -/
lemma relative_grid (u : ℕ) :
    |size (rounded u * 65536) - size u| ≤ max (size u/256) (1/2^134 : ℝ) := by
  rw [grid_error]
  have h : (distanceSteps u : ℝ) ≤ 32768 := by exact_mod_cast distanceSteps_le u
  apply (mul_le_mul_of_nonneg_right h (step_pos _).le).trans
  by_cases he : u / 8388608 = 0
  · apply le_max_of_le_right
    rw [step,spacing, show u / 65536 / 128 = 0 by omega]
    norm_num
  · apply le_max_of_le_left
    have hs : 8388608 * spacing (u / 65536) ≤ units u := by
      rw [spacing, units, if_neg he, show u / 65536 / 128 = u / 8388608 by omega]
      apply Nat.mul_le_mul_right
      omega
    have hr : (8388608:ℝ) * (spacing (u / 65536) : ℝ) ≤ (units u : ℝ) := by exact_mod_cast hs
    rw [step,size]
    linarith only [hr]

/-- The backward cast takes *an actual binary32 gradient component*.
    Its error follows from the deterministic bit conversion. -/
theorem component_from_bits (w : BitVec 32) (hw : finite32 w)
    (hr : |value32 w| ≤ 2) :
    finite16 (cast w) ∧ component (value32 w) (value32 (widen (cast w))) := by
  refine ⟨finite_cast w hw (hr.trans (by norm_num)),?_⟩
  rw [component,widen_exact,abs_sub_comm,cast_dist w hw,abs32]
  exact relative_grid _

variable {ι : Type*} [Fintype ι]

def unpack (x : Option ι → ℝ) : Vec ι := ⟨x none, fun i => x (some i)⟩

lemma pack_unpack (x : Option ι → ℝ) : pack (unpack x) = WithLp.toLp 2 x := by
  ext i
  cases i <;> rfl

lemma unpack_norm (x : Option ι → ℝ) : normSq (unpack x) = ‖WithLp.toLp 2 x‖ ^ 2 := by
  rw [← pack_norm_sq,pack_unpack]

/-- A zero output would require every input to have been at most 2^(-134)
    in magnitude. This is excluded by the dimension and norm conditions. -/
lemma stored_nonzero (u v : Option ι → ℝ)
    (hd : Fintype.card ι + 1 ≤ 65536)
    (hc : ∀ j, component (u j) (v j))
    (hfloor : (1/2^100:ℝ)^2 ≤ normSq (unpack u)) :
    0 < normSq (unpack v) := by
  by_contra! h
  rw [unpack_norm] at h
  have hz : (WithLp.toLp 2 v : Logits ι) = 0 :=
    norm_eq_zero.mp (by nlinarith only [h])
  have each (j : Option ι) : ‖u j‖ ^ 2 ≤ (1/2^134 : ℝ)^2 := by
    have hj := hc j
    have hzj : v j = 0 := by
      simpa only [PiLp.toLp_apply, PiLp.zero_apply] using congrArg (fun z : Logits ι => z j) hz
    rw [component, hzj,sub_zero] at hj
    rw [Real.norm_eq_abs]
    apply pow_le_pow_left₀ (abs_nonneg _) _ 2
    rcases le_max_iff.mp hj with h₁|h₁
    · linarith
    · exact h₁
  have ht := sum_le_sum (s := univ) (fun j _ => each j)
  rw [sum_const, card_univ, Fintype.card_option, nsmul_eq_mul] at ht
  have hdim : ((Fintype.card ι + 1 : ℕ) : ℝ) ≤ 65536 := by exact_mod_cast hd
  have total := ht.trans (mul_le_mul_of_nonneg_right hdim (sq_nonneg _))
  rw [unpack_norm,EuclideanSpace.norm_sq_eq] at hfloor
  simp only [PiLp.toLp_apply] at hfloor
  linarith only [hfloor,total]

lemma return_angle (u v : Option ι → ℝ) (hd : Fintype.card ι + 1 ≤ 65536)
    (hfloor : (1/2^100:ℝ) ≤ ‖WithLp.toLp 2 u‖)
    (hc : ∀ j, component (u j) (v j)) :
    let x : Logits ι := WithLp.toLp 2 u
    let y : Logits ι := WithLp.toLp 2 v
    x ≠ 0 ∧ y ≠ 0 ∧ InnerProductGeometry.angle x y ≤ 0.225 * Real.pi / 180 := by
  have hu : (1/2^100:ℝ)^2 ≤ normSq (unpack u) := by
    rw [unpack_norm]
    exact pow_le_pow_left₀ (by positivity) hfloor 2
  have hv := stored_nonzero u v hd hc hu
  have ha := return_cast _ _ hd hu hv (hc none) (fun i => hc (some i))
  rw [← pack_angle,pack_unpack,pack_unpack] at ha
  rw [unpack_norm] at hv
  refine ⟨?_, ?_, ha⟩
  · exact norm_pos_iff.mp (lt_of_lt_of_le (by norm_num) hfloor)
  · intro hz
    rw [hz,norm_zero] at hv
    norm_num at hv

theorem return_from_bits (u : Option ι → BitVec 32)
    (hf : ∀ j, finite32 (u j)) (hm : ∀ j, |value32 (u j)| ≤ 2)
    (hd : Fintype.card ι + 1 ≤ 65536)
    (hfloor : (1/2^100:ℝ) ≤ ‖WithLp.toLp 2 (original u)‖) :
    let x : Logits ι := WithLp.toLp 2 (original u)
    let y : Logits ι := WithLp.toLp 2 (stored u)
    (∀ j, finite16 (cast (u j))) ∧ x ≠ 0 ∧ y ≠ 0 ∧
    InnerProductGeometry.angle x y ≤ 0.225 * Real.pi / 180 := by
  have hc j := component_from_bits (u j) (hf j) (hm j)
  exact ⟨fun j => (hc j).1, return_angle _ _ hd hfloor (fun j => (hc j).2)⟩

end GradientAngle.BF16
end

/- The two conversions with an explicit kernel residual -/
noncomputable section

namespace GradientAngle.BF16
open scoped Gradient
open InnerProductGeometry

section Geometry
variable {V : Type*} [NormedAddCommGroup V] [InnerProductSpace ℝ V]

private lemma cos_unit {x y : V} (hx : ‖x‖ = 1) (hy : ‖y‖ = 1) :
    Real.cos (InnerProductGeometry.angle x y) = inner ℝ x y := by
  rw [cos_angle,hx,hy,one_mul,div_one]

private lemma residual_norm {x y : V} (hx : ‖x‖ = 1) (hy : ‖y‖ = 1) :
    ‖x - inner ℝ x y • y‖ = Real.sin (InnerProductGeometry.angle x y) := by
  apply (sq_eq_sq₀ (_root_.norm_nonneg _) (sin_angle_nonneg _ _)).mp
  rw [norm_sub_sq_real, hx, norm_smul, Real.norm_eq_abs, hy, mul_one,
    sq_abs, real_inner_smul_right]
  have h := Real.sin_sq_add_cos_sq (InnerProductGeometry.angle x y)
  rw [cos_unit hx hy] at h
  linarith only [h]

private lemma triangle_unit (x y z : V) (hx : ‖x‖ = 1) (hy : ‖y‖ = 1) (hz : ‖z‖ = 1) :
    InnerProductGeometry.angle x z ≤
      InnerProductGeometry.angle x y + InnerProductGeometry.angle y z := by
  by_contra! ht
  have hc := Real.cos_lt_cos_of_nonneg_of_le_pi
    (add_nonneg (angle_nonneg x y) (angle_nonneg y z)) (angle_le_pi x z) ht
  rw [Real.cos_add,cos_unit hx hz,cos_unit hx hy,cos_unit hy hz] at hc
  have hp := (abs_le.mp (abs_real_inner_le_norm
    (x - inner ℝ x y • y) (z - inner ℝ z y • y))).1
  rw [residual_norm hx hy,residual_norm hz hy,angle_comm z y,
    inner_sub_left,inner_sub_right,real_inner_smul_right,
    real_inner_smul_left,inner_sub_right,real_inner_smul_right,
    real_inner_self_eq_norm_sq,hy,real_inner_comm z y] at hp
  rw [real_inner_comm z y] at hc
  linarith only [hp,hc]

/-- Normalize the three nonzero vectors, then bound the inner product of
    their components orthogonal to the middle vector by Cauchy-Schwarz. -/
lemma angle_chain {x y z : V} (hx : x ≠ 0) (hy : y ≠ 0) (hz : z ≠ 0) :
    InnerProductGeometry.angle x z ≤
      InnerProductGeometry.angle x y + InnerProductGeometry.angle y z := by
  have pos (v : V) (h : v ≠ 0) : 0 < ‖v‖⁻¹ := inv_pos.mpr (norm_pos_iff.mpr h)
  have unit (v : V) (h : v ≠ 0) : ‖‖v‖⁻¹ • v‖ = 1 := by
    rw [norm_smul, Real.norm_eq_abs, abs_of_pos (pos v h),
        inv_mul_cancel₀ (norm_ne_zero_iff.mpr h)]
  have H := triangle_unit _ _ _ (unit _ hx) (unit _ hy) (unit _ hz)
  simpa only [angle_smul_left_of_pos _ _ (pos _ hx),
    angle_smul_left_of_pos _ _ (pos _ hy),angle_smul_right_of_pos _ _ (pos _ hz),
    angle_smul_right_of_pos _ _ (pos _ hy)] using H
end Geometry

variable {ι : Type*} [Fintype ι] [Nonempty ι]

/-- Composition with an arbitrary FP32 CE implementation, expressed by
    the angle between its concrete return words u and the exact CE gradient
    at the stored logits. The theorem does not set this residual to zero. -/
theorem two_casts (row u : Option ι → BitVec 32)
    (hf : ∀ j, finite32 (row j)) (hr : ∀ j, |value32 (row j)| ≤ 32)
    (hf' : ∀ j, finite32 (u j)) (hm : ∀ j, |value32 (u j)| ≤ 2)
    (hd : Fintype.card ι + 1 ≤ 65536)
    (hfloor : (1/2^100:ℝ) ≤ ‖WithLp.toLp 2 (original u)‖) :
    let x : Logits ι := WithLp.toLp 2 (original row)
    let y : Logits ι := WithLp.toLp 2 (stored row)
    let p : Logits ι := WithLp.toLp 2 (original u)
    let q : Logits ι := WithLp.toLp 2 (stored u)
    InnerProductGeometry.angle (∇ loss x) q ≤
      2.295 * Real.pi / 180 + InnerProductGeometry.angle (∇ loss y) p := by
  intro x y p q
  obtain ⟨_,_,_,hx,hy,ha⟩ := fp32_bf16_ce row hf hr
  obtain ⟨_,hp,hq,hb⟩ := return_from_bits u hf' hm hd hfloor
  have h₁ := angle_chain hx hy hq
  have h₂ := angle_chain hy hp hq
  linarith only [h₁,h₂,ha,hb]

end GradientAngle.BF16
end

/- When the original narrow range ceases to hold -/
noncomputable section
namespace GradientAngle.BF16
open scoped Gradient

lemma rounded_mono : Monotone rounded := by
  intro a b h
  rcases h.eq_or_lt with he|hl
  · rw [he]
  · unfold rounded
    omega

lemma zero_size (n : ℕ) (h : size n = 0) : size (rounded n * 65536) = 0 := by
  have h₀ : size 0 = 0 := by norm_num [size,units]
  have hn := size_strict.injective (h.trans h₀.symm)
  rw [hn, show rounded 0 = 0 by decide, zero_mul, h₀]

/-- With no overflow the bit conversion is order preserving. The two
    encodings of zero are included in the comparison. -/
theorem cast_mono (x y : BitVec 32) (hx : finite32 x) (hy : finite32 y)
    (h : value32 x ≤ value32 y) :
    value32 (widen (cast x)) ≤ value32 (widen (cast y)) := by
  have mono {a b : ℕ} (h : size a ≤ size b) :
      size (rounded a * 65536) ≤ size (rounded b * 65536) :=
    size_strict.monotone (Nat.mul_le_mul_right _ (rounded_mono (size_strict.le_iff_le.mp h)))
  simp only [value32,(widen_fields _).1, (widen_fields _).2,
    (cast_fields x hx).1,(cast_fields y hy).1,(cast_fields x hx).2,(cast_fields y hy).2] at h ⊢
  by_cases xp : x.toNat < 2147483648 <;> by_cases yp : y.toNat < 2147483648 <;>
    simp only [xp,yp,if_true,if_false,neg_le_neg_iff] at h ⊢
  · exact mono h
  · have hx₀ : size (mag32 x) = 0 := by
      linarith only [h,size_nonneg (mag32 x),size_nonneg (mag32 y)]
    have hy₀ : size (mag32 y) = 0 := by
      linarith only [h,size_nonneg (mag32 x),size_nonneg (mag32 y)]
    rw [zero_size _ hx₀,zero_size _ hy₀,neg_zero]
  · exact le_trans (neg_nonpos.mpr (size_nonneg _)) (size_nonneg _)
  · exact mono h

/-- A coarser fallback outside the narrow range. All original and stored
    values have to be finite. Ties are allowed. -/
theorem finite_peak {ι : Type*} [Fintype ι] [Nonempty ι] (row : Option ι → BitVec 32)
    (hf : ∀ j, finite32 (row j) ∧ finite16 (cast (row j))) :
    InnerProductGeometry.angle (∇ loss (WithLp.toLp 2 (original row)))
      (∇ loss (WithLp.toLp 2 (stored row))) ≤ Real.pi / 4 := by
  obtain ⟨i,_,hi⟩ := Finset.exists_max_image Finset.univ
    (fun i => original row (some i)) Finset.univ_nonempty
  rw [angle_identity]
  apply peak_ce _ _ _ _ (i := i) (fun j => hi j (Finset.mem_univ j))
  intro j
  exact cast_mono _ _ (hf (some j)).1 (hf (some i)).1 (hi j (Finset.mem_univ j))

end GradientAngle.BF16
end

-- Kernel axiom audit
#print axioms GradientAngle.ce_derivative
#print axioms GradientAngle.target_cancels
#print axioms GradientAngle.shift_or_target
#print axioms GradientAngle.binary
#print axioms GradientAngle.flip
#print axioms GradientAngle.reversed_scalar_angle
#print axioms GradientAngle.hard_label_angle
#print axioms GradientAngle.limit_tanh
#print axioms GradientAngle.nearest_order
#print axioms GradientAngle.peak_ce
#print axioms GradientAngle.two_degrees
#print axioms GradientAngle.weighted_shift
#print axioms GradientAngle.certified_one
#print axioms GradientAngle.return_cast
#print axioms GradientAngle.relative_ball
#print axioms GradientAngle.certified_parameter
#print axioms GradientAngle.boundary_witness
#print axioms GradientAngle.ratio_error
#print axioms GradientAngle.head_gram
#print axioms GradientAngle.certified_head
#print axioms GradientAngle.BF16.round_nearest_even
#print axioms GradientAngle.BF16.cast_error
#print axioms GradientAngle.BF16.cast_sharp
#print axioms GradientAngle.BF16.power_angle
#print axioms GradientAngle.BF16.bits_to_angle
#print axioms GradientAngle.BF16.end_to_end
#print axioms GradientAngle.BF16.ranked_witness
#print axioms GradientAngle.BF16.loss_gradient
#print axioms GradientAngle.BF16.angle_identity
#print axioms GradientAngle.BF16.fp32_bf16_ce
#print axioms GradientAngle.BF16.fp32_bf16_ce_witness
#print axioms GradientAngle.BF16.component_from_bits
#print axioms GradientAngle.BF16.return_from_bits
#print axioms GradientAngle.BF16.angle_chain
#print axioms GradientAngle.BF16.two_casts
#print axioms GradientAngle.BF16.finite_peak
#print axioms GradientAngle.BF16.widen_exact
#print axioms GradientAngle.BF16.power_cast
#print axioms GradientAngle.BF16.cast_mono
#print axioms GradientAngle.BF16.store_error
#print axioms GradientAngle.BF16.grid_error
