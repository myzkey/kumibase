import { isValidLocalDate, type LocalDate } from "@kumibase/datetime";

import { EARLIEST_SUPPORTED_DATE } from "./resolve.ts";

export type JpAbsenceKind =
  | "maternity"
  | "childcare"
  | "birth_childcare"
  | "caregiving"
  | "child_nursing"
  | "care_leave"
  | "menstrual"
  | "special"
  | "occupational_injury"
  | "company_shutdown"
  | "personal_sickness";

export type JpAbsencePolicy = {
  kind: JpAbsenceKind;
  attendanceTreatment: "deemed" | "exclude" | "ordinary_absence";
  paid: boolean;
  reference: string;
  effectiveFrom: LocalDate;
  effectiveTo: LocalDate | null;
};

/**
 * 年休の出勤率に対する効果だけを解決する。休暇を取得できる資格・申出期限、
 * 休業手当や育児介護の給付、時間数、個別労働制限はこの関数では認定しない。
 * paidは就業規則等で別に確認した値であり、法定みなし出勤とは独立している。
 */
export function absencePolicy(
  kind: string,
  date: LocalDate,
  options: { paid: boolean; companyDeemsAttendance?: boolean },
): JpAbsencePolicy {
  if (!isValidLocalDate(date) || date < EARLIEST_SUPPORTED_DATE)
    throw new RangeError("unsupported absence policy date");
  if (
    typeof options.paid !== "boolean" ||
    (options.companyDeemsAttendance !== undefined && typeof options.companyDeemsAttendance !== "boolean")
  ) {
    throw new RangeError("absence pay and attendance rules must be explicit booleans");
  }
  let attendanceTreatment: JpAbsencePolicy["attendanceTreatment"];
  let reference: string;
  let resolvedKind: JpAbsenceKind;
  switch (kind) {
    case "maternity":
    case "childcare":
    case "caregiving":
    case "occupational_injury":
      resolvedKind = kind;
      attendanceTreatment = "deemed";
      reference =
        "労働基準法39条10項（法定の産前産後・育児/介護休業・業務上傷病療養） https://www.mhlw.go.jp/web/t_doc?dataId=73022000&dataType=0";
      break;
    case "birth_childcare":
      if (date < "2022-10-01") throw new RangeError("birth childcare leave is not supported before 2022-10-01");
      resolvedKind = kind;
      attendanceTreatment = "deemed";
      reference =
        "労働基準法39条10項・育児介護休業法2条1号、令和3年改正Q&A6-3 https://www.mhlw.go.jp/content/11900000/000860549.pdf";
      break;
    case "company_shutdown":
      resolvedKind = kind;
      attendanceTreatment = "exclude";
      reference =
        "平成25年基発0710第3号 第1の3（使用者側に起因する経営・管理上の障害による休業） https://www.mhlw.go.jp/web/t_doc?dataId=00tb9536&dataType=1&pageNo=1";
      break;
    case "child_nursing":
    case "care_leave":
    case "menstrual":
    case "special":
    case "personal_sickness":
      resolvedKind = kind;
      attendanceTreatment = options.companyDeemsAttendance ? "deemed" : "ordinary_absence";
      reference = options.companyDeemsAttendance
        ? "会社規則の上乗せによるみなし出勤（有給/無給とは別設定）"
        : "法定のみなし出勤対象と自動認定しない。会社規則・個別事実の確認が必要 https://www.mhlw.go.jp/content/11909000/001662496.pdf";
      break;
    default:
      throw new RangeError(`unsupported absence kind: ${kind}`);
  }
  // 評価日をこの確認済みスナップショットの開始日とする。法律の施行日を表す値ではない。
  return {
    kind: resolvedKind,
    attendanceTreatment,
    paid: options.paid,
    reference,
    effectiveFrom: date,
    effectiveTo: null,
  };
}
