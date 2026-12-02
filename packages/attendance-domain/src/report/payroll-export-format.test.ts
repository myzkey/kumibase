import { describe, expect, it } from "vitest";

import { ClosingPeriod } from "../closing/closing-period.ts";
import { ClosingPeriodId } from "../shared/values.ts";
import { t, userId, uuid } from "../test-helpers.ts";
import {
  ExportColumnLabel,
  ExportFormatName,
  PayrollColumnSource,
  PayrollExportFormat,
} from "./payroll-export-format.ts";
import { PayrollExport } from "./payroll-export.ts";
import { fixture } from "./test-helpers.ts";
const column = (source: string, label: string) => ({
  source: PayrollColumnSource.of(source),
  label: ExportColumnLabel.of(label),
});
describe("給与ソフト向けの出力形式", () => {
  it("指定した列名・順序で出力し、分へ切り上げ、フレックス以外の不足は0にする", () => {
    const f = fixture(),
      period = ClosingPeriod.open({
        id: ClosingPeriodId.of(uuid()),
        tenantId: f.employee.tenantId,
        workplaceId: f.workplace.id,
        month: f.month,
      });
    period.close({ by: userId(), now: t(1) });
    const exported = PayrollExport.fromClosedPeriod(period, [f.book.snapshot(period)], [f.employee]);
    const format = PayrollExportFormat.of(ExportFormatName.of("給与連携"), [
      column("workedSeconds", "労働時間（分）"),
      column("employeeCode", "社員番号"),
      column("flexShortage", "不足（分）"),
    ]);
    expect(format.cells(exported)).toEqual([
      ["労働時間（分）", "社員番号", "不足（分）"],
      ["2", "001", "0"],
    ]);
    expect(f.book.totals.get("workedSeconds").seconds).toBe(61);
  });
  it("社員番号・時間列のない形式、列や見出しの重複、未知の区分を拒否する", () => {
    const name = ExportFormatName.of("給与");
    for (const cols of [
      [],
      [column("workedSeconds", "時間")],
      [column("employeeCode", "社員番号")],
      [column("employeeCode", "同名"), column("workedSeconds", "同名")],
      [column("employeeCode", "社員番号"), column("employeeCode", "番号"), column("workedSeconds", "時間")],
    ])
      expect(() => PayrollExportFormat.of(name, cols)).toThrow(/invalid_payroll_columns/);
    expect(() => PayrollColumnSource.of("salaryYen")).toThrow(/invalid_payroll_column_source/);
  });
});
