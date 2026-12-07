import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Attendance } from "@kumibase/attendance-application";
import type { Actor, Organization } from "@kumibase/platform-application";

import { routes } from "../api/contracts.ts";

export function mountAttendanceRoutes(
  app: OpenAPIHono,
  deps: {
    attendance: Attendance;
    organization: Organization;
    actor: (request: Request) => Promise<Actor>;
    sealLater: (tenantId: string) => void;
    ipAddressHeaders: string[];
  },
): void {
  const { attendance, organization } = deps;
  const changed = (a: Actor) => deps.sealLater(a.membership.tenantId.value);
  app.openapi(routes.saveEmployeeRetirement, async (c) => {
    const actor = await deps.actor(c.req.raw);
    const result = await attendance.employeeRetirement.save(actor, c.req.valid("param").id, c.req.valid("json"));
    changed(actor);
    return c.json(result, 200);
  });
  app.openapi(routes.organization, async (c) => c.json(await organization.list(await deps.actor(c.req.raw)), 200));
  app.openapi(routes.createWorkplace, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await organization.createWorkplace(a, {
        name: b.name,
        specialMeasure: b.specialMeasure,
        timeZone: b.timeZone,
      });
    changed(a);
    return c.json(result, 201);
  });
  app.openapi(routes.createDepartment, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await organization.createDepartment(a, { name: b.name, parentId: b.parentId });
    changed(a);
    return c.json(result, 201);
  });
  app.openapi(routes.employment, async (c) =>
    c.json(await organization.getEmployment(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(routes.setEmployment, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await organization.setEmployment(a, c.req.valid("param").id, {
        effectiveFrom: b.effectiveFrom,
        workplaceId: b.workplaceId,
        departmentId: b.departmentId,
        jobTitle: b.jobTitle,
        employmentType: b.employmentType,
        expectedVersion: b.expectedVersion,
      });
    changed(a);
    return c.json(result, 200);
  });
  app.openapi(routes.personnel, async (c) =>
    c.json(await organization.getPersonnel(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(routes.setPersonnel, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await organization.setPersonnel(a, c.req.valid("param").id, {
        birthDate: b.birthDate,
        gender: b.gender,
        address: b.address,
        retireReason: b.retireReason,
        statutoryDetails: b.statutoryDetails,
        expectedVersion: b.expectedVersion,
      });
    changed(a);
    return c.json(result, 200);
  });
  app.openapi(routes.workSystems, async (c) =>
    c.json(await attendance.settings.listSystems(await deps.actor(c.req.raw)), 200),
  );
  app.openapi(routes.createWorkSystem, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await attendance.settings.createSystem(a, {
        name: b.name,
        effectiveFrom: b.effectiveFrom,
        definition: {
          kind: b.definition.kind,
          schedule: b.definition.schedule ?? null,
          fixedWeekdays: b.definition.fixedWeekdays ?? null,
          flex: b.definition.flex
            ? {
                ...b.definition.flex,
                contractSeconds: b.definition.flex.contractSeconds ?? null,
                standardDaySeconds: b.definition.flex.standardDaySeconds ?? null,
              }
            : null,
        },
      });
    changed(a);
    return c.json(result, 201);
  });
  app.openapi(routes.workplaceSettings, async (c) =>
    c.json(await attendance.settings.getWorkplace(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(routes.setWorkRule, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      l = b.legalHoliday,
      result = await attendance.settings.setRule(a, c.req.valid("param").id, {
        effectiveFrom: b.effectiveFrom,
        weekStart: b.weekStart,
        closingDay: b.closingDay,
        autoDeductBreak: b.autoDeductBreak,
        legalHoliday: { kind: l.kind, day: l.day === undefined ? null : l.day },
        expectedVersion: b.expectedVersion,
        ...(b.correctionReason ? { correctionReason: b.correctionReason } : {}),
      });
    changed(a);
    return c.json(result, 200);
  });
  app.openapi(routes.setHolidayCalendar, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await attendance.settings.setCalendar(a, c.req.valid("param").id, {
        effectiveFrom: b.effectiveFrom,
        weekdays: b.weekdays,
        includeNationalHolidays: b.includeNationalHolidays,
        expectedVersion: b.expectedVersion,
        ...(b.correctionReason ? { correctionReason: b.correctionReason } : {}),
      });
    changed(a);
    return c.json(result, 200);
  });

  app.openapi(routes.calendarOverrides, async (c) =>
    c.json(
      await attendance.settings.listOverrides(await deps.actor(c.req.raw), c.req.valid("param").id, {
        from: c.req.valid("query").from,
        to: c.req.valid("query").to,
      }),
      200,
    ),
  );
  app.openapi(routes.removeCalendarOverride, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await attendance.settings.removeOverride(a, c.req.valid("param").id, {
        overrideId: c.req.valid("param").overrideId,
        date: c.req.valid("query").date,
      });
    changed(a);
    return c.json(result, 200);
  });
  app.openapi(routes.createCalendarOverride, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await attendance.settings.setOverride(a, c.req.valid("param").id, {
        date: b.date,
        kind: b.kind,
      });
    changed(a);
    return c.json(result, 201);
  });
  app.openapi(routes.assignment, async (c) =>
    c.json(await attendance.settings.getAssignment(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(routes.setAssignment, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await attendance.settings.setAssignment(a, c.req.valid("param").id, {
        effectiveFrom: b.effectiveFrom,
        workSystemId: b.workSystemId,
        leaveGrantClass: b.leaveGrantClass,
        leaveGrantMethod: b.leaveGrantMethod,
        weeklyWorkdays: b.weeklyWorkdays,
        hourlyLeaveAgreement: b.hourlyLeaveAgreement ?? null,
        annualWorkdays: b.annualWorkdays ?? null,
        weeklyContractSeconds: b.weeklyContractSeconds ?? null,
        expectedVersion: b.expectedVersion,
        ...(b.correctionReason ? { correctionReason: b.correctionReason } : {}),
      });
    changed(a);
    return c.json(result, 200);
  });

  app.openapi(routes.shifts, async (c) =>
    c.json(
      await attendance.settings.listShifts(await deps.actor(c.req.raw), c.req.valid("param").id, {
        from: c.req.valid("query").from,
        to: c.req.valid("query").to,
      }),
      200,
    ),
  );
  app.openapi(routes.assignShift, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await attendance.settings.assignShift(a, c.req.valid("param").id, {
        date: b.date,
        schedule: b.schedule ?? null,
        replacesId: b.replacesId,
      });
    changed(a);
    return c.json(result, 201);
  });

  app.openapi(routes.attendanceClock, async (c) => c.json(attendance.clock(await deps.actor(c.req.raw)), 200));
  app.openapi(routes.attendanceContext, async (c) =>
    c.json(await attendance.context(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(routes.punch, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      location = b.location ?? null;
    const ip =
      deps.ipAddressHeaders
        .map((h) => c.req.header(h))
        .find((v) => Boolean(v))
        ?.split(",")[0]
        ?.trim() ?? null;
    const result = await attendance.punch(
      a,
      c.req.valid("header")["idempotency-key"],
      {
        kind: b.kind,
        source: b.source ?? "web",
        occurredAt: b.occurredAt === undefined ? null : b.occurredAt,
        location,
      },
      { ip, userAgent: c.req.header("user-agent") ?? null },
    );
    changed(a);
    return c.json(result, 201);
  });
  app.openapi(routes.punches, async (c) =>
    c.json(
      await attendance.punches(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        from: Number(c.req.valid("query").from),
        to: Number(c.req.valid("query").to),
      }),
      200,
    ),
  );
  app.openapi(routes.monthlyReport, async (c) =>
    c.json(
      await attendance.monthly(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        workplaceId: c.req.valid("query").workplaceId,
        month: c.req.valid("query").month,
      }),
      200,
    ),
  );
  app.openapi(routes.employeeWorkProtection, async (c) =>
    c.json(await attendance.workProtections.get(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(routes.saveEmployeeWorkProtection, async (c) => {
    const actor = await deps.actor(c.req.raw);
    const result = await attendance.workProtections.save(actor, c.req.valid("param").id, c.req.valid("json"));
    changed(actor);
    return c.json(result, 200);
  });
  app.openapi(routes.flexPeriodConditions, async (c) =>
    c.json(
      await attendance.flexConditions.get(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        ...c.req.valid("query"),
      }),
      200,
    ),
  );
  app.openapi(routes.saveFlexPeriodConditions, async (c) => {
    const actor = await deps.actor(c.req.raw);
    const result = await attendance.flexConditions.save(actor, {
      employeeId: c.req.valid("param").id,
      ...c.req.valid("query"),
      ...c.req.valid("json"),
    });
    changed(actor);
    return c.json(result, 200);
  });
  app.openapi(routes.flexForecastSummary, async (c) =>
    c.json(
      await attendance.flexForecast.summary(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        month: c.req.valid("query").month,
      }),
      200,
    ),
  );
  app.openapi(routes.flexForecast, async (c) =>
    c.json(
      await attendance.flexForecast.evaluate(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        workplaceId: c.req.valid("query").workplaceId,
        month: c.req.valid("query").month,
      }),
      200,
    ),
  );
  app.openapi(routes.simulateFlexForecast, async (c) =>
    c.json(
      await attendance.flexForecast.evaluate(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        workplaceId: c.req.valid("query").workplaceId,
        month: c.req.valid("query").month,
        plans: c.req.valid("json").plans,
      }),
      200,
    ),
  );
  app.openapi(routes.dailyReport, async (c) =>
    c.json(
      await attendance.daily(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        workplaceId: c.req.valid("query").workplaceId,
        date: c.req.valid("query").date,
      }),
      200,
    ),
  );
}
