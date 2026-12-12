import Std

namespace KumiBase.LawVersion

/-- An ordered civil-date key YYYYMMDD, not epoch seconds. Calendar parsing is outside this model. -/
abbrev DateKey := Nat

inductive Scope where
  | all | sme | large
  deriving BEq, DecidableEq

structure Amendment where
  id : String
  effectiveFrom : DateKey
  scope : Scope
  deriving BEq

def InScope (scope : Scope) (sme : Bool) : Prop :=
  scope = .all ∨ (scope = .sme ∧ sme = true) ∨ (scope = .large ∧ sme = false)
  deriving Decidable

def Applicable (a : Amendment) (date : DateKey) (sme : Bool) : Prop :=
  a.effectiveFrom ≤ date ∧ InScope a.scope sme
  deriving Decidable

def applicable (a : Amendment) (date : DateKey) (sme : Bool) : Bool :=
  decide (a.effectiveFrom ≤ date) &&
    match a.scope with
    | .all => true
    | .sme => sme
    | .large => !sme

theorem applicable_iff (a : Amendment) (date : DateKey) (sme : Bool) :
    applicable a date sme = true ↔ Applicable a date sme := by
  cases a with
  | mk id effective scope => cases scope <;> cases sme <;> simp [applicable, Applicable, InScope]

def selected (amendments : List Amendment) (date : DateKey) (sme : Bool) : List Amendment :=
  amendments.filter (fun a => applicable a date sme)

theorem selected_iff (amendments : List Amendment) (date : DateKey) (sme : Bool) (a : Amendment) :
    a ∈ selected amendments date sme ↔ a ∈ amendments ∧ Applicable a date sme := by
  simp [selected, applicable_iff]

theorem no_early_application (a : Amendment) (date : DateKey) (sme : Bool)
    (h : date < a.effectiveFrom) : applicable a date sme = false := by
  simp [applicable, Nat.not_le.mpr h]

/-- Appending any future amendment preserves the entire selected list and its order. -/
theorem future_preserves (amendments : List Amendment) (date : DateKey) (sme : Bool)
    (future : Amendment) (h : date < future.effectiveFrom) :
    selected (amendments ++ [future]) date sme = selected amendments date sme := by
  simp [selected, List.filter_append, no_early_application future date sme h]

/-- Both amendments survive on a shared effective day; input order is retained.
    This does not claim that conflicting patches commute. -/
theorem same_day_keeps_both (a b : Amendment) (date : DateKey) (sme : Bool)
    (ha : Applicable a date sme) (hb : Applicable b date sme) :
    selected [a, b] date sme = [a, b] := by
  have h1 := (applicable_iff a date sme).mpr ha
  have h2 := (applicable_iff b date sme).mpr hb
  simp [selected, h1, h2]

/-- Independently reviewed legal milestones; see docs/reviews/formal-verification/traceability.md.
    No generation from packages/jp/src/versions.ts. LL-7.2 / LL-10.6 reuse existing IDs. -/
def milestones : List Amendment := [
  ⟨"2010-overtime-premium-large", 20100401, .large⟩,
  ⟨"2010-hourly-leave", 20100401, .all⟩,
  ⟨"2019-workstyle-large", 20190401, .large⟩,
  ⟨"2019-flex-and-leave", 20190401, .all⟩,
  ⟨"2020-workstyle-sme", 20200401, .sme⟩,
  ⟨"2020-record-retention", 20200401, .all⟩,
  ⟨"2023-overtime-premium-sme", 20230401, .sme⟩]

def SelectionSpec (date : DateKey) (sme : Bool) (ids : List String) : Prop :=
  ids = (selected milestones date sme).map (·.id)

def checkSelection (date : DateKey) (sme : Bool) (ids : List String) : Bool :=
  ids == (selected milestones date sme).map (·.id)

theorem checkSelection_iff (date : DateKey) (sme : Bool) (ids : List String) :
    checkSelection date sme ids = true ↔ SelectionSpec date sme ids := by
  simp [checkSelection, SelectionSpec]

/-- Day-level applicability only. A period spanning the 2023 milestone still requires review. -/
def PremiumSpec (date : DateKey) (sme enabled : Bool) : Prop :=
  (enabled = true ↔ (sme = false ∧ 20100401 ≤ date) ∨ (sme = true ∧ 20230401 ≤ date))

def premiumEnabled (date : DateKey) (sme : Bool) : Bool :=
  decide ((if sme then 20230401 else 20100401) ≤ date)

def checkPremium (date : DateKey) (sme enabled : Bool) : Bool :=
  enabled == premiumEnabled date sme

theorem checkPremium_iff (date : DateKey) (sme enabled : Bool) :
    checkPremium date sme enabled = true ↔ PremiumSpec date sme enabled := by
  cases sme <;> cases enabled <;> simp [checkPremium, premiumEnabled, PremiumSpec]

end KumiBase.LawVersion
