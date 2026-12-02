import { requireOneOf, requireText, StringValue, ValidationError } from "@kumibase/platform-domain";

import { ATTENDANCE_LIMITS } from "../shared/values.ts";
import { PAYROLL_TIME_COLUMNS, type PayrollExport } from "./payroll-export.ts";

const SOURCES = [
  "employeeCode",
  "employeeName",
  ...PAYROLL_TIME_COLUMNS,
  "flexShortage",
  "flexWithinStatutoryExcess",
] as const;
/** 給与ソフトの列順・列名。特定製品の形式をドメインに固定しない。 */
export class PayrollColumnSource extends StringValue {
  declare private readonly brand: "PayrollColumnSource";
  static of(value: string): PayrollColumnSource {
    return new PayrollColumnSource(requireOneOf(SOURCES, value, "payroll_column_source"));
  }
}
export class ExportColumnLabel extends StringValue {
  declare private readonly brand: "ExportColumnLabel";
  static of(value: string): ExportColumnLabel {
    return new ExportColumnLabel(requireText(value, "export_column_label", ATTENDANCE_LIMITS.exportColumnLabel.max));
  }
}
export class ExportFormatName extends StringValue {
  declare private readonly brand: "ExportFormatName";
  static of(value: string): ExportFormatName {
    return new ExportFormatName(requireText(value, "export_format_name", ATTENDANCE_LIMITS.exportFormatName.max));
  }
}
export type PayrollColumn = { readonly source: PayrollColumnSource; readonly label: ExportColumnLabel };
export class PayrollExportFormat {
  private constructor(
    readonly name: ExportFormatName,
    readonly columns: readonly PayrollColumn[],
  ) {}
  static of(name: ExportFormatName, columns: readonly PayrollColumn[]): PayrollExportFormat {
    if (
      !columns.length ||
      columns.length > SOURCES.length ||
      !columns.some((c) => c.source.value === "employeeCode") ||
      !columns.some((c) => !["employeeCode", "employeeName"].includes(c.source.value)) ||
      new Set(columns.map((c) => c.source.value)).size !== columns.length ||
      new Set(columns.map((c) => c.label.value)).size !== columns.length
    )
      throw new ValidationError("invalid_payroll_columns");
    return new PayrollExportFormat(name, Object.freeze(columns.map((c) => Object.freeze({ ...c }))));
  }
  /** 中立なセルの表現。CSV の引用・改行・文字コード・式評価の対策はアダプタで行う。 */
  cells(exported: PayrollExport): readonly (readonly string[])[] {
    return Object.freeze([
      Object.freeze(this.columns.map((c) => c.label.value)),
      ...exported.rows.map((row) =>
        Object.freeze(
          this.columns.map((c) => {
            if (c.source.value === "employeeCode") return row.employeeCode.value;
            if (c.source.value === "employeeName") return row.employeeName.value;
            if (c.source.value === "flexShortage") return String(Math.ceil((row.flex?.shortage.seconds ?? 0) / 60));
            if (c.source.value === "flexWithinStatutoryExcess")
              return String(Math.ceil((row.flex?.withinStatutoryExcess.seconds ?? 0) / 60));
            const key = requireOneOf(PAYROLL_TIME_COLUMNS, c.source.value, "payroll_column_source");
            return String(row.minutes(key).value);
          }),
        ),
      ),
    ]);
  }
}
