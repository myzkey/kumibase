import { auditMessagesJa } from "../../../../i18n/audit-messages-ja.ts";
import { complianceLabels } from "../../../entities/attendance/index.ts";
import { t } from "../../../shared/i18n/index.ts";
import { weekdayLabels } from "../../../shared/lib/format/index.ts";

const isAuditKey = (key: string): key is keyof typeof auditMessagesJa => Object.hasOwn(auditMessagesJa, key);
function label(key: string, fallback: string): string {
  return isAuditKey(key) ? t(key) : fallback;
}

export const auditAction = (action: string): string => label(`audit.action.${action}`, action);
export const auditField = (field: string): string => label(`audit.field.${field}`, field);
export function auditSubject(subject: string): string {
  const separator = subject.indexOf(":");
  if (separator < 0) return subject;
  return `${label(`audit.subject.${subject.slice(0, separator)}`, subject.slice(0, separator))}: ${subject.slice(separator + 1)}`;
}

/** Only defined code fields are translated. IDs, reasons and other entered text remain verbatim. */
export function auditValue(action: string, field: string, value: unknown): string {
  if (value == null) return "—";
  if (Array.isArray(value)) return value.map((item) => auditValue(action, field, item)).join(t("audit.listSeparator"));
  if (typeof value === "boolean") return t(value ? "audit.boolean.true" : "audit.boolean.false");
  if (typeof value !== "string" && typeof value !== "number") return JSON.stringify(value) ?? "—";
  if (field === "fields" && typeof value === "string") return auditField(value);
  if ((field === "weekStart" || field === "holidayWeekdays") && /^[0-6]$/.test(String(value)))
    return weekdayLabels()[Number(value)]!;
  const text = String(value);
  if (action === "overtime_agreement.detect" && field === "code") return complianceLabels()[text] ?? text;
  let group: string;
  switch (field) {
    case "roles":
    case "beforeRoles":
      group = "roles";
      break;
    case "kind":
    case "source":
      group = `${action.split(".")[0]}.${field}`;
      break;
    case "size":
    case "origin":
    case "unit":
    case "decision":
    case "type":
    case "employmentType":
    case "leaveGrantClass":
    case "severity":
    case "acknowledgmentKind":
    case "legalHoliday":
      group = field;
      break;
    default:
      return text;
  }
  return label(`audit.value.${group}.${text}`, text);
}
