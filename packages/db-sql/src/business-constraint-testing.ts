import { ATTENDANCE_LIMITS } from "@kumibase/attendance-domain";
import { LIMITS } from "@kumibase/platform-domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BusinessHarness } from "./business-testing.ts";
import type { SqlValue } from "./executor.ts";

type Values = Record<string, SqlValue>;
const uuid = () => crypto.randomUUID();
const CHECK = /check constraint/i;
const validTotals = JSON.stringify({
  workedSeconds: 10,
  statutorySeconds: 10,
  withinScheduledSeconds: 10,
  extraWithinStatutorySeconds: 0,
  overtimeSeconds: 0,
  overtimeOver60hSeconds: 0,
  lateNightSeconds: 0,
  legalHolidaySeconds: 0,
  paidLeaveSeconds: 0,
});
const specs: readonly [string, Values][] = [
  ["workplaces", { name: "" }],
  ["workplaces", { name: "😀".repeat(LIMITS.workplaceName.max + 1) }],
  ["workplaces", { special_measure: 2 }],
  ["workplaces", { timezone: "a".repeat(LIMITS.timeZone.max + 1) }],
  ["workplaces", { id: "a".repeat(36) }],
  ["departments", { name: "😀".repeat(LIMITS.departmentName.max + 1) }],
  ["departments", { closed_at: 99 }],
  ["departments", { version: 0 }],
  ["employee_personnel", { birth_date: "1990-01-01" }],
  ["employee_personnel", { address: "平文住所" }],
  ["employee_personnel", { gender: "other" }],
  ["employee_personnel", { retire_reason: "😀".repeat(LIMITS.retireReason.max + 1) }],
  ["employee_personnel", { anonymized_at: 100, gender: "male" }],
  ["employment_histories", { version: 0 }],
  ["employment_terms", { job_title: "😀".repeat(LIMITS.jobTitle.max + 1) }],
  ["employment_terms", { employment_type: "contractor" }],
  ["employment_terms", { effective_from: "2026-02-30" }],
  ["attendance_assignment_histories", { updated_at: -1 }],
  ["attendance_assignments", { leave_grant_class: "days3", weekly_workdays: null }],
  ["attendance_assignments", { leave_grant_class: "days3", weekly_workdays: 4 }],
  ["attendance_assignments", { leave_grant_method: "fixed_date", grant_month_day: "02-29" }],
  ["attendance_assignments", { weekly_workdays: 8 }],
  ["work_systems", { name: "😀".repeat(ATTENDANCE_LIMITS.workSystemName.max + 1) }],
  ["work_system_versions", { kind: "flex" }],
  ["work_system_versions", { end: 9 * 3600 }],
  ["work_system_versions", { break_seconds: 9 * 3600 }],
  ["work_system_versions", { settlement_months: 1 }],
  ["work_system_versions", { effective_from: "0999-01-01" }],
  ["work_rule_histories", { version: 0 }],
  ["work_rules", { closing_day: 29 }],
  ["work_rules", { week_start: 7 }],
  ["work_rules", { legal_holiday_kind: "weekday", legal_holiday_day: null }],
  ["work_rules", { effective_from: "2026-04-02" }],
  ["holiday_calendar_histories", { version: 0 }],
  ["holiday_calendars", { weekdays: 127 }],
  ["holiday_calendars", { include_national_holidays: 2 }],
  ["calendar_overrides", { date: "2026-04-31" }],
  ["calendar_overrides", { kind: "sunday" }],
  ["shift_assignments", { start: null }],
  ["shift_assignments", { break_seconds: 9 * 3600 }],
  ["requests", { required_steps: ATTENDANCE_LIMITS.approvalSteps.max + 1 }],
  ["requests", { reason: "😀".repeat(ATTENDANCE_LIMITS.reason.max + 1) }],
  ["requests", { type: "leave", leave_unit: "hours", leave_hours: null }],
  ["requests", { type: "leave", leave_unit: "day", leave_hours: 1 }],
  ["requests", { status: "done" }],
  ["request_corrections", { target_id: null, at: null }],
  ["request_corrections", { kind: "in" }],
  ["request_corrections", { seq: 21 }],
  ["request_decisions", { step: 6 }],
  ["request_decisions", { comment: "😀".repeat(ATTENDANCE_LIMITS.comment.max + 1) }],
  ["request_decisions", { decision: "yes" }],
  ["punch_events", { occurred_at: 401 }],
  ["punch_events", { voided: 1 }],
  ["punch_events", { source: "correction", request_id: null }],
  ["punch_events", { user_agent: "😀".repeat(ATTENDANCE_LIMITS.userAgent.max + 1) }],
  ["punch_events", { lat: 91, lng: 0 }],
  ["punch_events", { lat: 35, lng: null }],
  ["punch_events", { kind: "in" }],
  ["punch_events", { ip: "not-an-ip" }],
  ["leave_grants", { days: 0 }],
  ["leave_grants", { days: 40.5 }],
  ["leave_grants", { days: 0.75 }],
  ["leave_grants", { expires_on: "2026-04-01" }],
  ["leave_grants", { attended: 11, workdays: 10 }],
  ["leave_grants", { attended: 1, workdays: null }],
  ["leave_usages", { unit: "hours", hours: null }],
  ["leave_usages", { unit: "day", hours: 1 }],
  ["leave_usages", { origin: "request", request_id: null }],
  ["leave_usages", { cancelled_at: 99 }],
  ["closing_periods", { period: "2026-13" }],
  ["closing_events", { seq: 2, event: "reopen", reason: null }],
  ["closing_events", { seq: 3 }],
  ["closing_results", { engine_version: "x".repeat(ATTENDANCE_LIMITS.engineVersion.max + 1) }],
  ["closing_results", { totals: "{}" }],
  ["closing_results", { totals: validTotals.replace('"overtimeOver60hSeconds":0', '"overtimeOver60hSeconds":1') }],
  ["agreements36", { general_monthly: 0 }],
  ["agreements36", { general_annual: 100 }],
  ["agreements36", { special_monthly: 300000, special_annual: null, special_max_months: 6 }],
  ["agreements36", { filed_on: "2027-04-01" }],
  ["agreement36_findings", { code: "unknown" }],
  ["agreement36_findings", { severity: "info" }],
  ["agreement36_findings", { notified_at: 99 }],
];

export function defineBusinessConstraintContract(name: string, makeHarness: () => Promise<BusinessHarness>): void {
  describe(`業務のDB制約(${name})`, () => {
    let h: BusinessHarness;
    const tenant = uuid();
    const put = (table: string, values: Values) =>
      h.run(
        `INSERT INTO ${table} (${Object.keys(values)
          .map((k) => `"${k}"`)
          .join(", ")}) VALUES (${Object.keys(values)
          .map(() => "?")
          .join(", ")})`,
        Object.values(values),
      );
    beforeAll(async () => {
      h = await makeHarness();
      await put("tenants", { id: tenant, name: "会社", enterprise_size: "sme", created_at: 100 });
    }, 60_000);
    afterAll(async () => h?.close());
    const fixture = async (target: string) => {
      const employee = uuid(),
        workplace = uuid(),
        system = uuid(),
        request = uuid(),
        period = uuid(),
        agreement = uuid();
      const meta = { version: 1, created_at: 100, updated_at: 100 },
        head = { tenant_id: tenant, version: 1, updated_at: 100 };
      const rows: Record<string, Values> = {
        workplaces: {
          id: workplace,
          tenant_id: tenant,
          name: "事業場",
          special_measure: 0,
          timezone: "Asia/Tokyo",
          ...meta,
        },
        departments: { id: uuid(), tenant_id: tenant, parent_id: null, name: "部署", closed_at: null, ...meta },
        employee_personnel: {
          ...head,
          employee_id: employee,
          birth_date: null,
          gender: null,
          address: null,
          retire_reason: null,
          anonymized_at: null,
        },
        employment_histories: { ...head, employee_id: employee },
        employment_terms: {
          tenant_id: tenant,
          employee_id: employee,
          effective_from: "2026-04-01",
          workplace_id: workplace,
          department_id: null,
          job_title: null,
          employment_type: "regular",
        },
        attendance_assignment_histories: { ...head, employee_id: employee },
        attendance_assignments: {
          tenant_id: tenant,
          employee_id: employee,
          effective_from: "2026-04-01",
          work_system_id: system,
          leave_grant_class: "full",
          leave_grant_method: "hire_date",
          grant_month_day: null,
          weekly_workdays: null,
        },
        work_systems: { id: system, tenant_id: tenant, name: "制度", ...meta },
        work_system_versions: {
          tenant_id: tenant,
          work_system_id: system,
          effective_from: "2026-04-01",
          kind: "fixed",
          start: 32400,
          end: 64800,
          break_seconds: 3600,
          settlement_months: null,
          frame_basis: null,
          contract_seconds: null,
        },
        work_rule_histories: { ...head, workplace_id: workplace },
        work_rules: {
          tenant_id: tenant,
          workplace_id: workplace,
          effective_from: "2026-04-01",
          week_start: 1,
          closing_day: 0,
          auto_deduct_break: 1,
          legal_holiday_kind: "weekday",
          legal_holiday_day: 0,
        },
        holiday_calendar_histories: { ...head, workplace_id: workplace },
        holiday_calendars: {
          tenant_id: tenant,
          workplace_id: workplace,
          effective_from: "2026-04-01",
          weekdays: 65,
          include_national_holidays: 1,
        },
        calendar_overrides: {
          id: uuid(),
          tenant_id: tenant,
          workplace_id: workplace,
          date: "2026-04-01",
          kind: "holiday",
          created_at: 100,
        },
        shift_assignments: {
          id: uuid(),
          tenant_id: tenant,
          employee_id: employee,
          date: "2026-04-01",
          start: 32400,
          end: 64800,
          break_seconds: 3600,
          superseded_by: null,
          created_at: 100,
        },
        requests: {
          id: request,
          tenant_id: tenant,
          employee_id: employee,
          requested_by: uuid(),
          type: "punch_correction",
          date: "2026-04-01",
          leave_unit: null,
          leave_hours: null,
          reason: null,
          status: "pending",
          required_steps: 1,
          ...meta,
        },
        request_corrections: {
          tenant_id: tenant,
          request_id: request,
          seq: 1,
          target_id: null,
          kind: "clock_in",
          at: 100,
        },
        request_decisions: {
          tenant_id: tenant,
          request_id: request,
          step: 1,
          decided_by: uuid(),
          decision: "approve",
          comment: null,
          decided_at: 100,
        },
        punch_events: {
          id: uuid(),
          tenant_id: tenant,
          employee_id: employee,
          kind: "clock_in",
          occurred_at: 100,
          recorded_at: 100,
          source: "web",
          supersedes_id: null,
          voided: 0,
          request_id: null,
          ip: null,
          user_agent: null,
          lat: null,
          lng: null,
        },
        leave_grants: {
          id: uuid(),
          tenant_id: tenant,
          employee_id: employee,
          date: "2026-04-01",
          days: 10,
          expires_on: "2028-04-01",
          source: "statutory",
          attended: null,
          workdays: null,
          created_at: 100,
        },
        leave_usages: {
          id: uuid(),
          tenant_id: tenant,
          employee_id: employee,
          date: "2026-04-01",
          unit: "day",
          hours: null,
          origin: "planned",
          request_id: null,
          cancelled_at: null,
          created_at: 100,
        },
        closing_periods: { id: period, tenant_id: tenant, workplace_id: workplace, period: "2026-04", version: 1 },
        closing_events: {
          tenant_id: tenant,
          closing_period_id: period,
          seq: 1,
          event: "close",
          actor: uuid(),
          reason: null,
          occurred_at: 100,
        },
        closing_results: {
          tenant_id: tenant,
          closing_period_id: period,
          closing_seq: 1,
          employee_id: employee,
          totals: validTotals,
          engine_version: "0.3.0",
        },
        agreements36: {
          id: agreement,
          tenant_id: tenant,
          workplace_id: workplace,
          period_start: "2026-04-01",
          general_monthly: 162000,
          general_annual: 1296000,
          special_monthly: null,
          special_annual: null,
          special_max_months: null,
          yearly_variable: 0,
          filed_on: null,
          ...meta,
        },
        agreement36_findings: {
          id: uuid(),
          tenant_id: tenant,
          agreement_id: agreement,
          employee_id: employee,
          period_start: "2026-04-01",
          code: "approaching_monthly",
          severity: "warning",
          detected_at: 100,
          notified_at: null,
        },
      };
      await put("employees", {
        id: employee,
        tenant_id: tenant,
        employee_code: employee.slice(0, 8),
        name: "従業員",
        hire_date: "2026-04-01",
        ...meta,
      });
      for (const parentTable of [
        "workplaces",
        "work_systems",
        "employment_histories",
        "attendance_assignment_histories",
        "work_rule_histories",
        "holiday_calendar_histories",
        "requests",
        "closing_periods",
        "agreements36",
      ]) {
        // 参照先と検証対象が同じ表なら、別の ID を使う。履歴ヘッダーだけは同じ所有者で1行なので省く。
        if (parentTable === target && parentTable.endsWith("histories")) continue;
        await put(parentTable, rows[parentTable]!);
        if (parentTable === target) rows[parentTable] = { ...rows[parentTable], id: uuid() };
      }
      if (target === "closing_results") await put("closing_events", rows.closing_events!);
      return { rows, employee, workplace, system, request, period, agreement };
    };
    it.each(specs.map(([table, changes]) => [table, JSON.stringify(changes).slice(0, 90), changes] as const))(
      "%s は不正な行を拒否する: %s",
      async (table, _label, changes) => {
        const { rows } = await fixture(table);
        await expect(put(table, { ...rows[table], ...changes })).rejects.toThrow(CHECK);
      },
    );
    it("名前・理由・コメントはコードポイントで数え、上限ちょうどの値を保存できる", async () => {
      for (const [table, field, max] of [
        ["workplaces", "name", LIMITS.workplaceName.max],
        ["departments", "name", LIMITS.departmentName.max],
        ["employment_terms", "job_title", LIMITS.jobTitle.max],
        ["work_systems", "name", ATTENDANCE_LIMITS.workSystemName.max],
        ["requests", "reason", ATTENDANCE_LIMITS.reason.max],
        ["request_decisions", "comment", ATTENDANCE_LIMITS.comment.max],
        ["employee_personnel", "retire_reason", LIMITS.retireReason.max],
        ["punch_events", "user_agent", ATTENDANCE_LIMITS.userAgent.max],
      ] as const) {
        const { rows } = await fixture(table);
        await expect(put(table, { ...rows[table], [field]: "😀".repeat(max) })).resolves.toBeUndefined();
      }
    });
    it("追記のみの表は UPDATE と DELETE を拒否し、打刻の証跡は消去だけを許す", async () => {
      for (const table of [
        "employment_terms",
        "attendance_assignments",
        "work_system_versions",
        "work_rules",
        "holiday_calendars",
        "request_corrections",
        "request_decisions",
        "leave_grants",
        "closing_events",
        "closing_results",
      ]) {
        const { rows } = await fixture(table);
        await put(table, rows[table]!);
        const row = rows[table]!;
        const key = Object.keys(row).find((k) => k !== "tenant_id")!;
        await expect(
          h.run(`UPDATE ${table} SET tenant_id = tenant_id WHERE tenant_id = ? AND "${key}" = ?`, [tenant, row[key]!]),
        ).rejects.toThrow(CHECK);
        await expect(
          h.run(`DELETE FROM ${table} WHERE tenant_id = ? AND "${key}" = ?`, [tenant, row[key]!]),
        ).rejects.toThrow(CHECK);
      }
      const { rows } = await fixture("punch_events"),
        p: Values = { ...rows.punch_events, ip: "127.0.0.1" };
      await put("punch_events", p);
      await expect(h.run("UPDATE punch_events SET occurred_at = 101 WHERE id = ?", [p.id!])).rejects.toThrow(CHECK);
      await expect(h.run("DELETE FROM punch_events WHERE id = ?", [p.id!])).rejects.toThrow(CHECK);
      await h.run("UPDATE punch_events SET ip = NULL WHERE id = ?", [p.id!]);
      await expect(h.run("UPDATE punch_events SET ip = '127.0.0.1' WHERE id = ?", [p.id!])).rejects.toThrow(CHECK);
    });
    it("部署の木は10段までで、循環・子のある部署の廃止・廃止済み部署の変更を拒否する", async () => {
      const { rows } = await fixture("departments"),
        root = rows.departments!;
      await put("departments", root);
      let parent = root.id!;
      for (let depth = 2; depth <= LIMITS.departmentDepth.max; depth++) {
        const child = { ...root, id: uuid(), parent_id: parent };
        await put("departments", child);
        parent = child.id;
      }
      await expect(put("departments", { ...root, id: uuid(), parent_id: parent })).rejects.toThrow(/departments_tree/);
      await expect(h.run("UPDATE departments SET parent_id = ? WHERE id = ?", [parent, root.id!])).rejects.toThrow(
        /departments_tree/,
      );
      await expect(h.run("UPDATE departments SET closed_at = 100 WHERE id = ?", [root.id!])).rejects.toThrow(
        /departments_tree/,
      );
      await h.run("UPDATE departments SET closed_at = 100 WHERE id = ?", [parent]);
      await expect(h.run("UPDATE departments SET name = '変更' WHERE id = ?", [parent])).rejects.toThrow(
        /departments_closed/,
      );
      await expect(put("departments", { ...root, id: uuid(), parent_id: parent })).rejects.toThrow(/departments_tree/);
    });
    it("承認されていない申請の打刻修正・有給取得と自己承認を DB でも拒否する", async () => {
      const { rows, request } = await fixture("punch_events");
      await put("request_corrections", rows.request_corrections!);
      await expect(
        put("punch_events", { ...rows.punch_events, source: "correction", request_id: request }),
      ).rejects.toThrow(/punch_events_approved_request/);
      await expect(
        put("leave_usages", { ...rows.leave_usages, origin: "request", request_id: request }),
      ).rejects.toThrow(/leave_usages_approved_request/);
      await expect(
        put("request_decisions", { ...rows.request_decisions, decided_by: rows.requests!.requested_by! }),
      ).rejects.toThrow(/request_decisions_valid/);
      await put("request_decisions", rows.request_decisions!);
      await h.run("UPDATE requests SET status = 'approved' WHERE id = ?", [request]);
      await expect(
        put("punch_events", { ...rows.punch_events, source: "correction", request_id: request, occurred_at: 101 }),
      ).rejects.toThrow(/punch_events_request_payload/);
    });
  });
}
