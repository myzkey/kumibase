import type { AttendanceUnitOfWork } from "@kumibase/attendance-application";
import * as A from "@kumibase/attendance-domain";
import { CalendarDate, EmployeeId, TenantId, Version, WorkplaceId } from "@kumibase/platform-domain";

import { absenceRepository } from "./absence-repository.ts";
import { agreementConditionsRepository } from "./agreement-conditions-repository.ts";
import { attendanceHistoryRepositories, schedule, scheduleValues } from "./attendance-history-repositories.ts";
import { closingRepository } from "./closing-repository.ts";
import type { Row } from "./executor.ts";
import { flexPeriodConditionsRepository } from "./flex-period-conditions-repository.ts";
import type { PersonnelCipher } from "./personnel-cipher.ts";
import { insert, read, type RepositoryContext, type Values } from "./repository-context.ts";
import { requestRepository } from "./request-repository.ts";
import { bool, num, numOrNull, str, strOrNull, ts, tsOrNull } from "./row.ts";
import { workProtectionRepository } from "./work-protection-repository.ts";

type Repositories = Pick<
  AttendanceUnitOfWork,
  | "workProtections"
  | "flexPeriodConditions"
  | "absences"
  | "workSystems"
  | "attendanceAssignments"
  | "workRules"
  | "holidayCalendars"
  | "calendarOverrides"
  | "shifts"
  | "punches"
  | "requests"
  | "leaveGrants"
  | "leaveUsages"
  | "closingPeriods"
  | "agreementConditions"
  | "overtimeAgreements"
  | "overtimeFindings"
>;
const identities = (r: Row) => ({
  tenantId: TenantId.of(str(r, "tenant_id")),
  employeeId: EmployeeId.of(str(r, "employee_id")),
});
const toOverride = (r: Row) =>
  A.CalendarOverride.reconstitute({
    id: A.CalendarOverrideId.of(str(r, "id")),
    tenantId: TenantId.of(str(r, "tenant_id")),
    workplaceId: WorkplaceId.of(str(r, "workplace_id")),
    date: CalendarDate.of(str(r, "date")),
    kind: A.CalendarDayKind.of(str(r, "kind")),
    createdAt: ts(r, "created_at"),
  });
const toShift = (r: Row) => {
  const superseded = strOrNull(r, "superseded_by");
  return A.ShiftAssignment.reconstitute({
    id: A.ShiftAssignmentId.of(str(r, "id")),
    ...identities(r),
    date: CalendarDate.of(str(r, "date")),
    schedule: schedule(r),
    supersededBy: superseded === null ? null : A.ShiftAssignmentId.of(superseded),
    createdAt: ts(r, "created_at"),
  });
};
const toPunch = (r: Row) => {
  const supersedes = strOrNull(r, "supersedes_id"),
    request = strOrNull(r, "request_id"),
    ip = strOrNull(r, "ip"),
    ua = strOrNull(r, "user_agent"),
    lat = numOrNull(r, "lat");
  return A.PunchEvent.reconstitute({
    id: A.PunchEventId.of(str(r, "id")),
    ...identities(r),
    kind: A.PunchKind.of(str(r, "kind")),
    occurredAt: ts(r, "occurred_at"),
    recordedAt: ts(r, "recorded_at"),
    source: A.PunchSource.of(str(r, "source")),
    supersedesId: supersedes === null ? null : A.PunchEventId.of(supersedes),
    voided: bool(r, "voided"),
    requestId: request === null ? null : A.AttendanceRequestId.of(request),
    evidence: {
      ip: ip === null ? null : A.IpAddress.of(ip),
      userAgent: ua === null ? null : A.UserAgent.of(ua),
      location: lat === null ? null : A.GeoPoint.of(lat, num(r, "lng")),
    },
  });
};
const toGrant = (r: Row) => {
  const attended = numOrNull(r, "attended");
  return A.LeaveGrant.reconstitute({
    id: A.LeaveGrantId.of(str(r, "id")),
    ...identities(r),
    date: CalendarDate.of(str(r, "date")),
    days: A.LeaveDays.of(num(r, "days")),
    expiresOn: CalendarDate.of(str(r, "expires_on")),
    source: A.LeaveGrantSource.of(str(r, "source")),
    attendance: attended === null ? null : A.AttendanceRatio.of(attended, num(r, "workdays")),
    createdAt: ts(r, "created_at"),
  });
};
const toUsage = (r: Row) => {
  const hours = numOrNull(r, "hours"),
    request = strOrNull(r, "request_id");
  return A.LeaveUsage.reconstitute({
    id: A.LeaveUsageId.of(str(r, "id")),
    ...identities(r),
    date: CalendarDate.of(str(r, "date")),
    unit: A.LeaveUnit.of(str(r, "unit")),
    hours: hours === null ? null : A.LeaveHours.of(hours),
    origin: A.LeaveOrigin.of(str(r, "origin")),
    requestId: request === null ? null : A.AttendanceRequestId.of(request),
    cancelledAt: tsOrNull(r, "cancelled_at"),
    createdAt: ts(r, "created_at"),
  });
};
const limitsValues = (l: A.OvertimeLimits): Values => ({
  general_monthly: l.generalMonthly.seconds,
  general_annual: l.generalAnnual.seconds,
  special_monthly: l.special?.monthlyWithHoliday.seconds ?? null,
  special_annual: l.special?.annual.seconds ?? null,
  special_max_months: l.special?.maxMonthsOverGeneral ?? null,
  yearly_variable: Number(l.yearlyVariable),
});
const toAgreement = (r: Row) => {
  const special = numOrNull(r, "special_monthly"),
    filed = strOrNull(r, "filed_on");
  return A.OvertimeAgreement.reconstitute({
    id: A.Agreement36Id.of(str(r, "id")),
    tenantId: TenantId.of(str(r, "tenant_id")),
    workplaceId: WorkplaceId.of(str(r, "workplace_id")),
    periodStart: CalendarDate.of(str(r, "period_start")),
    limits: A.OvertimeLimits.of({
      generalMonthly: A.WorkDuration.ofSeconds(num(r, "general_monthly")),
      generalAnnual: A.WorkDuration.ofSeconds(num(r, "general_annual")),
      special:
        special === null
          ? null
          : {
              monthlyWithHoliday: A.WorkDuration.ofSeconds(special),
              annual: A.WorkDuration.ofSeconds(num(r, "special_annual")),
              maxMonthsOverGeneral: num(r, "special_max_months"),
            },
      yearlyVariable: bool(r, "yearly_variable"),
    }),
    filedOn: filed === null ? null : CalendarDate.of(filed),
    version: Version.of(num(r, "version")),
    createdAt: ts(r, "created_at"),
    updatedAt: ts(r, "updated_at"),
  });
};
const toFinding = (r: Row) =>
  A.OvertimeFinding.reconstitute({
    id: A.Agreement36FindingId.of(str(r, "id")),
    ...identities(r),
    agreementId: A.Agreement36Id.of(str(r, "agreement_id")),
    periodStart: CalendarDate.of(str(r, "period_start")),
    code: A.FindingCode.of(str(r, "code")),
    severity: A.FindingSeverity.of(str(r, "severity")),
    detectedAt: ts(r, "detected_at"),
    notifiedAt: tsOrNull(r, "notified_at"),
  });

export function attendanceRepositories(c: RepositoryContext, cipher?: PersonnelCipher): Repositories {
  return {
    workProtections: workProtectionRepository(c, cipher),
    flexPeriodConditions: flexPeriodConditionsRepository(c),
    absences: absenceRepository(c),
    agreementConditions: agreementConditionsRepository(c),
    ...attendanceHistoryRepositories(c),
    requests: requestRepository(c),
    closingPeriods: closingRepository(c),
    calendarOverrides: {
      async listByWorkplace(t, w, from, to) {
        return (
          await read(
            c,
            t,
            "SELECT * FROM calendar_overrides WHERE tenant_id = ? AND workplace_id = ? AND date BETWEEN ? AND ? ORDER BY date, id",
            [w.value, from.value, to.value],
          )
        ).map(toOverride);
      },
      add(o) {
        insert(c, o.tenantId, "calendar_overrides", {
          id: o.id.value,
          tenant_id: o.tenantId.value,
          workplace_id: o.workplaceId.value,
          date: o.date.value,
          kind: o.kind.value,
          created_at: o.createdAt.value,
        });
      },
      remove(o) {
        c.stage(
          o.tenantId,
          "DELETE FROM calendar_overrides WHERE tenant_id = ? AND id = ?",
          [o.tenantId.value, o.id.value],
          1,
        );
      },
    },
    shifts: {
      async listCurrent(t, e, from, to) {
        return (
          await read(
            c,
            t,
            "SELECT * FROM shift_assignments WHERE tenant_id = ? AND employee_id = ? AND date BETWEEN ? AND ? AND superseded_by IS NULL ORDER BY date, id",
            [e.value, from.value, to.value],
          )
        ).map(toShift);
      },
      async findById(t, id) {
        const [r] = await read(c, t, "SELECT * FROM shift_assignments WHERE tenant_id = ? AND id = ?", [id.value]);
        return r ? toShift(r) : null;
      },
      add(s) {
        insert(c, s.tenantId, "shift_assignments", {
          id: s.id.value,
          tenant_id: s.tenantId.value,
          employee_id: s.employeeId.value,
          date: s.date.value,
          ...scheduleValues(s.schedule),
          superseded_by: s.supersededBy?.value ?? null,
          created_at: s.createdAt.value,
        });
      },
      markSuperseded(s) {
        if (!s.supersededBy) throw new Error("shift is not superseded");
        c.stage(
          s.tenantId,
          "UPDATE shift_assignments SET superseded_by = ? WHERE tenant_id = ? AND id = ? AND superseded_by IS NULL",
          [s.supersededBy.value, s.tenantId.value, s.id.value],
          1,
        );
      },
    },
    punches: {
      async findById(t, e, id) {
        const [r] = await c.db.read(
          { tenantId: t.value },
          "SELECT * FROM punch_events WHERE tenant_id = ? AND employee_id = ? AND id = ?",
          [t.value, e.value, id.value],
        );
        return r ? toPunch(r) : null;
      },
      async listByEmployee(t, e, from, to) {
        return (
          await c.db.read(
            { tenantId: t.value },
            "WITH RECURSIVE selected AS (SELECT * FROM punch_events WHERE tenant_id = ? AND employee_id = ? AND occurred_at BETWEEN ? AND ? UNION SELECT p.* FROM punch_events p JOIN selected s ON p.supersedes_id = s.id AND p.tenant_id = s.tenant_id AND p.employee_id = s.employee_id) SELECT * FROM selected ORDER BY recorded_at, id",
            [t.value, e.value, from.value, to.value],
          )
        ).map(toPunch);
      },
      add(p) {
        insert(c, p.tenantId, "punch_events", {
          id: p.id.value,
          tenant_id: p.tenantId.value,
          employee_id: p.employeeId.value,
          kind: p.kind.value,
          occurred_at: p.occurredAt.value,
          recorded_at: p.recordedAt.value,
          source: p.source.value,
          supersedes_id: p.supersedesId?.value ?? null,
          voided: Number(p.voided),
          request_id: p.requestId?.value ?? null,
          ip: p.evidence.ip?.value ?? null,
          user_agent: p.evidence.userAgent?.value ?? null,
          lat: p.evidence.location?.lat ?? null,
          lng: p.evidence.location?.lng ?? null,
        });
      },
    },
    leaveGrants: {
      async listByEmployee(t, e) {
        return (
          await read(c, t, "SELECT * FROM leave_grants WHERE tenant_id = ? AND employee_id = ? ORDER BY date, id", [
            e.value,
          ])
        ).map(toGrant);
      },
      add(g) {
        insert(c, g.tenantId, "leave_grants", {
          id: g.id.value,
          tenant_id: g.tenantId.value,
          employee_id: g.employeeId.value,
          date: g.date.value,
          days: g.days.value,
          expires_on: g.expiresOn.value,
          source: g.source.value,
          attended: g.attendance?.attended ?? null,
          workdays: g.attendance?.workdays ?? null,
          created_at: g.createdAt.value,
        });
      },
    },
    leaveUsages: {
      async listByEmployee(t, e) {
        return (
          await read(c, t, "SELECT * FROM leave_usages WHERE tenant_id = ? AND employee_id = ? ORDER BY date, id", [
            e.value,
          ])
        ).map(toUsage);
      },
      async findById(t, id) {
        const [r] = await read(c, t, "SELECT * FROM leave_usages WHERE tenant_id = ? AND id = ?", [id.value]);
        return r ? toUsage(r) : null;
      },
      add(u) {
        insert(c, u.tenantId, "leave_usages", {
          id: u.id.value,
          tenant_id: u.tenantId.value,
          employee_id: u.employeeId.value,
          date: u.date.value,
          unit: u.unit.value,
          hours: u.hours?.value ?? null,
          origin: u.origin.value,
          request_id: u.requestId?.value ?? null,
          cancelled_at: u.cancelledAt?.value ?? null,
          created_at: u.createdAt.value,
        });
      },
      saveCancellation(u) {
        if (!u.cancelledAt) throw new Error("leave usage is not cancelled");
        c.stage(
          u.tenantId,
          "UPDATE leave_usages SET cancelled_at = ? WHERE tenant_id = ? AND id = ? AND cancelled_at IS NULL",
          [u.cancelledAt.value, u.tenantId.value, u.id.value],
          1,
        );
      },
    },
    overtimeAgreements: {
      async findById(t, id) {
        const [r] = await read(c, t, "SELECT * FROM agreements36 WHERE tenant_id = ? AND id = ?", [id.value]);
        return r ? toAgreement(r) : null;
      },
      async listByWorkplace(t, w) {
        return (
          await read(
            c,
            t,
            "SELECT * FROM agreements36 WHERE tenant_id = ? AND workplace_id = ? ORDER BY period_start, id",
            [w.value],
          )
        ).map(toAgreement);
      },
      add(a) {
        insert(c, a.tenantId, "agreements36", {
          id: a.id.value,
          tenant_id: a.tenantId.value,
          workplace_id: a.workplaceId.value,
          period_start: a.periodStart.value,
          ...limitsValues(a.limits),
          filed_on: a.filedOn?.value ?? null,
          version: a.version.value,
          created_at: a.createdAt.value,
          updated_at: a.updatedAt.value,
        });
      },
      update(a) {
        c.stage(
          a.tenantId,
          "UPDATE agreements36 SET general_monthly = ?, general_annual = ?, special_monthly = ?, special_annual = ?, special_max_months = ?, yearly_variable = ?, filed_on = ?, version = ?, updated_at = ? WHERE tenant_id = ? AND id = ? AND version = ? AND filed_on IS NULL",
          [
            ...Object.values(limitsValues(a.limits)),
            a.filedOn?.value ?? null,
            a.version.next().value,
            a.updatedAt.value,
            a.tenantId.value,
            a.id.value,
            a.version.value,
          ],
          1,
        );
      },
    },
    overtimeFindings: {
      add(f) {
        insert(c, f.tenantId, "agreement36_findings", {
          id: f.id.value,
          tenant_id: f.tenantId.value,
          agreement_id: f.agreementId.value,
          employee_id: f.employeeId.value,
          period_start: f.periodStart.value,
          code: f.code.value,
          severity: f.severity.value,
          detected_at: f.detectedAt.value,
          notified_at: f.notifiedAt?.value ?? null,
        });
      },
      async listUnnotified(t) {
        return (
          await read(
            c,
            t,
            "SELECT * FROM agreement36_findings WHERE tenant_id = ? AND notified_at IS NULL ORDER BY detected_at, id",
            [],
          )
        ).map(toFinding);
      },
      saveNotified(f) {
        if (!f.notifiedAt) throw new Error("finding is not notified");
        c.stage(
          f.tenantId,
          "UPDATE agreement36_findings SET notified_at = ? WHERE tenant_id = ? AND id = ? AND notified_at IS NULL",
          [f.notifiedAt.value, f.tenantId.value, f.id.value],
          1,
        );
      },
    },
  };
}
