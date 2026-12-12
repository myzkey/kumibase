import Std

namespace KumiBase.Overtime

/-- LL-7.1: a quantity specification, independent of the subtraction algorithm.
    Seconds are whole, nonnegative quantities; the threshold is constant within a run. -/
def ExcessSpec (threshold total result : Nat) : Prop :=
  (total ≤ threshold ∧ result = 0) ∨
  (threshold < total ∧ result + threshold = total)

def excess (threshold total : Nat) : Nat := total - threshold

theorem excess_iff (threshold total result : Nat) :
    result = excess threshold total ↔ ExcessSpec threshold total result := by
  unfold excess ExcessSpec
  omega

/-- Existence prevents an inconsistent specification from passing vacuously. -/
theorem excess_exists (threshold total : Nat) :
    ExcessSpec threshold total (excess threshold total) :=
  (excess_iff threshold total _).mp rfl

theorem excess_bounded {threshold total result : Nat}
    (h : ExcessSpec threshold total result) : result ≤ total := by
  unfold ExcessSpec at h
  omega

def IncrementSpec (threshold before today result : Nat) : Prop :=
  ∃ prior after, ExcessSpec threshold before prior ∧
    ExcessSpec threshold (before + today) after ∧ prior + result = after

def increment (threshold before today : Nat) : Nat :=
  excess threshold (before + today) - excess threshold before

def checkIncrement (threshold before today result : Nat) : Bool :=
  result == increment threshold before today

theorem increment_iff (threshold before today result : Nat) :
    result = increment threshold before today ↔ IncrementSpec threshold before today result := by
  simp only [IncrementSpec, ← excess_iff]
  unfold increment excess
  constructor
  · intro h
    exact ⟨before - threshold, before + today - threshold, rfl, rfl, by omega⟩
  · rintro ⟨prior, after, hp, ha, hs⟩
    omega

/-- Both soundness and completeness, for every proposed result. -/
theorem checkIncrement_iff (threshold before today result : Nat) :
    checkIncrement threshold before today result = true ↔ IncrementSpec threshold before today result := by
  simpa [checkIncrement] using increment_iff threshold before today result

theorem increment_bounded (threshold before today : Nat) :
    increment threshold before today ≤ today := by
  unfold increment excess
  omega

def sumIncrements (threshold before : Nat) : List Nat → Nat
  | [] => 0
  | today :: rest => increment threshold before today + sumIncrements threshold (before + today) rest

/-- Any finite list, including empty, zero and one-second boundary quantities.
    No assumption that the threshold was already crossed. -/
theorem telescoping (threshold before : Nat) (days : List Nat) :
    excess threshold before + sumIncrements threshold before days =
      excess threshold (before + days.sum) := by
  induction days generalizing before with
  | nil => simp [sumIncrements]
  | cons today rest ih =>
    simp only [sumIncrements, List.sum_cons]
    have h := ih (before + today)
    unfold increment excess at *
    omega

def checkTotal (threshold : Nat) (days : List Nat) (result : Nat) : Bool :=
  result == excess threshold days.sum

theorem checkTotal_iff (threshold : Nat) (days : List Nat) (result : Nat) :
    checkTotal threshold days result = true ↔ ExcessSpec threshold days.sum result := by
  simpa [checkTotal] using excess_iff threshold days.sum result

end KumiBase.Overtime
