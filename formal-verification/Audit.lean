import Lean
import KumiBase

open Lean Elab Command

-- Inspect transitive dependencies of every theorem in the project namespace.
-- Only Lean's standard logical foundations are allowed.
run_cmd do
  let env ← getEnv
  let allowed := #[``propext, ``Classical.choice, ``Quot.sound]
  let required := #[``KumiBase.Overtime.excess_iff, ``KumiBase.Overtime.excess_exists,
    ``KumiBase.Overtime.excess_bounded, ``KumiBase.Overtime.increment_iff,
    ``KumiBase.Overtime.checkIncrement_iff, ``KumiBase.Overtime.increment_bounded,
    ``KumiBase.Overtime.telescoping, ``KumiBase.Overtime.checkTotal_iff,
    ``KumiBase.LawVersion.applicable_iff, ``KumiBase.LawVersion.selected_iff,
    ``KumiBase.LawVersion.no_early_application, ``KumiBase.LawVersion.future_preserves,
    ``KumiBase.LawVersion.same_day_keeps_both, ``KumiBase.LawVersion.checkSelection_iff,
    ``KumiBase.LawVersion.checkPremium_iff]
  for name in required do
    unless (env.find? name).any (·.isTheorem) do
      throwError "missing required theorem: {name}"
  let mut count : Nat := 0
  for (name, info) in env.constants.toList do
    if `KumiBase |>.isPrefixOf name then
      if info.isTheorem then
        count := count + 1
        let dependencies ← collectAxioms name
        for dependency in dependencies do
          unless allowed.contains dependency do
            throwError "untrusted dependency: {name} -> {dependency}"
  unless count ≥ required.size do
    throwError "unexpected theorem count: {count}"
  logInfo m!"PASS: audited {count} project theorems; only standard logical foundations"
