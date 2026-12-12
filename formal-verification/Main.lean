import Lean
import KumiBase

open Lean KumiBase

/-- JSON transport validation is tested separately; it is not part of the mathematical proof. -/
def safeNat (j : Json) : Except String Nat := do
  let n ← fromJson? j
  if n > 9007199254740991 then throw "integer exceeds JavaScript safe range"
  return n

def fieldNat (j : Json) (key : String) : Except String Nat := do
  safeNat (← j.getObjVal? key)

def validDateKey (date : Nat) : Bool :=
  let year := date / 10000
  let month := date / 100 % 100
  let day := date % 100
  let leap := year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
  let days := if month == 2 then (if leap then 29 else 28)
    else if [4, 6, 9, 11].contains month then 30 else 31
  decide (1 ≤ month ∧ month ≤ 12 ∧ 1 ≤ day ∧ day ≤ days)

def judge (j : Json) : Except String Json := do
  let id : String ← j.getObjValAs? (α := String) "id"
  let kind : String ← j.getObjValAs? (α := String) "kind"
  let (specId, ok, expected) ← match kind with
    | "increment" => do
      let threshold ← fieldNat j "threshold"
      let before ← fieldNat j "before"
      let today ← fieldNat j "today"
      let result ← fieldNat j "result"
      if before + today > 9007199254740991 then throw "sum exceeds JavaScript safe range"
      pure ("LL-7.1", Overtime.checkIncrement threshold before today result,
        toJson (Overtime.increment threshold before today))
    | "total" => do
      let threshold ← fieldNat j "threshold"
      let raw ← j.getObjValAs? (α := Array Json) "days"
      let days ← raw.toList.mapM safeNat
      if days.sum > 9007199254740991 then throw "sum exceeds JavaScript safe range"
      let result ← fieldNat j "result"
      pure ("LL-7.1", Overtime.checkTotal threshold days result,
        toJson (Overtime.excess threshold days.sum))
    | "law" => do
      let date ← fieldNat j "date"
      if date < 20010401 || date > 99991231 || !validDateKey date then throw "unsupported civil-date key"
      let sme ← j.getObjValAs? (α := Bool) "sme"
      let ids ← j.getObjValAs? (α := List String) "ids"
      let enabled ← j.getObjValAs? (α := Bool) "enabled"
      pure ("LL-7.2/LL-10.6", LawVersion.checkSelection date sme ids && LawVersion.checkPremium date sme enabled,
        Json.mkObj [("ids", toJson ((LawVersion.selected LawVersion.milestones date sme).map (·.id))),
          ("enabled", toJson (LawVersion.premiumEnabled date sme))])
    | _ => throw "unknown request kind"
  return Json.mkObj [("id", toJson id), ("specId", toJson specId), ("ok", toJson ok),
    ("expected", expected), ("input", j)]

def main : IO UInt32 := do
  let stdin ← IO.getStdin
  let stdout ← IO.getStdout
  let mut failed := false
  let mut seen := false
  repeat
    let line ← stdin.getLine
    if line.isEmpty then break
    seen := true
    let response := (Json.parse line).bind judge
    match response with
    | .ok result =>
      stdout.putStrLn result.compress
      if (result.getObjValAs? (α := Bool) "ok").toOption != some true then failed := true
    | .error message =>
      failed := true
      stdout.putStrLn (Json.mkObj [("ok", toJson false), ("error", toJson message)]).compress
  if !seen then
    stdout.putStrLn (Json.mkObj [("ok", toJson false), ("error", toJson "no cases received")]).compress
    return 1
  return if failed then 1 else 0
