import * as D from "@kumibase/platform-domain";

import type { Actor } from "./platform.ts";
import type { CivilTime, Clock, IdGenerator, UnitOfWork, UnitOfWorkFactory } from "./ports.ts";

export type OrganizationDeps = {
  uow: UnitOfWorkFactory;
  clock: Clock;
  ids: IdGenerator;
  personnelEnabled: boolean;
  validateWorkplaceTransfer?: (
    actor: Actor,
    input: { employeeId: string; fromWorkplaceId: string; toWorkplaceId: string; effectiveFrom: string },
  ) => Promise<void>;
  time: CivilTime;
};
export function requireVersion(actual: number | undefined, expected: number | null): void {
  if (expected !== null) D.Version.of(expected);
  if ((actual ?? null) !== expected) throw new D.ConflictError("stale_version");
}
export function recordChanges(tx: UnitOfWork, actor: Actor, ...aggregates: D.AggregateRoot[]): void {
  for (const a of aggregates)
    for (const event of a.pullEvents())
      tx.audit.append(D.auditRecordFromEvent(actor.membership.tenantId, actor.userId, event, actor.auditContext));
}
export function requireOtherEmployee(actor: Actor, id: D.EmployeeId): void {
  if (actor.membership.employeeId?.equals(id)) throw new D.ForbiddenError("self_employment_change");
}
const workplaceDto = (w: D.Workplace) => ({
  id: w.id.value,
  name: w.name.value,
  specialMeasure: w.specialMeasure,
  timeZone: w.timeZone.value,
  version: w.version.value,
});
const departmentDto = (d: D.Department) => ({
  id: d.id.value,
  name: d.name.value,
  parentId: d.parentId?.value ?? null,
  closedAt: d.closedAt?.value ?? null,
  version: d.version.value,
});
const personnelDto = (p: D.PersonnelRecord) => ({
  employeeId: p.employeeId.value,
  birthDate: p.birthDate?.value ?? null,
  statutoryDetails: p.statutoryDetails?.value ?? null,
  gender: p.gender?.value ?? null,
  address: p.address?.value ?? null,
  retireReason: p.retireReason?.value ?? null,
  anonymizedAt: p.anonymizedAt?.value ?? null,
  version: p.version.value,
});
export function createOrganization(deps: OrganizationDeps) {
  const now = () => D.Timestamp.of(deps.clock.now());
  const employee = async (tx: UnitOfWork, actor: Actor, id: string) => {
    const e = await tx.employees.findById(actor.membership.tenantId, D.EmployeeId.of(id));
    if (!e) throw new D.NotFoundError("employee_not_found");
    return e;
  };
  return {
    async list(actor: Actor) {
      actor.membership.authorize("member.manage");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId;
      return {
        workplaces: (await tx.workplaces.listByTenant(t)).map(workplaceDto),
        departments: (await tx.departments.listByTenant(t)).map(departmentDto),
        personnelEnabled: deps.personnelEnabled,
      };
    },
    async createWorkplace(actor: Actor, input: { name: string; specialMeasure: boolean; timeZone: string }) {
      actor.membership.authorize("member.manage");
      const w = D.Workplace.create({
          id: D.WorkplaceId.of(deps.ids.next()),
          tenantId: actor.membership.tenantId,
          name: D.WorkplaceName.of(input.name),
          specialMeasure: input.specialMeasure,
          timeZone: D.TimeZone.of(input.timeZone),
          now: now(),
        }),
        tx = deps.uow.begin();
      tx.workplaces.add(w);
      recordChanges(tx, actor, w);
      await tx.commit();
      return workplaceDto(w);
    },
    async createDepartment(actor: Actor, input: { name: string; parentId: string | null }) {
      actor.membership.authorize("member.manage");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId;
      const parent =
        input.parentId === null ? null : await tx.departments.findById(t, D.DepartmentId.of(input.parentId));
      if (input.parentId !== null && !parent) throw new D.NotFoundError("department_not_found");
      const d = D.Department.create({
        id: D.DepartmentId.of(deps.ids.next()),
        tenantId: t,
        name: D.DepartmentName.of(input.name),
        parent,
        tree: D.DepartmentTree.of(await tx.departments.listByTenant(t)),
        now: now(),
      });
      tx.departments.add(d);
      recordChanges(tx, actor, d);
      await tx.commit();
      return departmentDto(d);
    },
    async setEmployment(
      actor: Actor,
      id: string,
      input: {
        effectiveFrom: string;
        workplaceId: string;
        departmentId: string | null;
        jobTitle: string | null;
        employmentType: string;
        expectedVersion: number | null;
      },
    ) {
      actor.membership.authorize("member.manage");
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, id),
        t = actor.membership.tenantId;
      requireOtherEmployee(actor, e.id);
      const workplace = await tx.workplaces.findById(t, D.WorkplaceId.of(input.workplaceId));
      if (!workplace) throw new D.NotFoundError("workplace_not_found");
      const dep =
        input.departmentId === null ? null : await tx.departments.findById(t, D.DepartmentId.of(input.departmentId));
      if (input.departmentId !== null && !dep) throw new D.NotFoundError("department_not_found");
      dep?.requireOpen();
      const effective = D.CalendarDate.of(input.effectiveFrom);
      if (effective.isBefore(e.hireDate) || (e.retireDate && effective.isAfter(e.retireDate)))
        throw new D.ValidationError("employment_date_outside_employment");
      const terms = {
        workplaceId: workplace.id,
        departmentId: dep?.id ?? null,
        jobTitle: input.jobTitle === null ? null : D.JobTitle.of(input.jobTitle),
        employmentType: D.EmploymentType.of(input.employmentType),
      };
      const revision = await tx.revision.read(t);
      const existing = await tx.employmentHistories.findByEmployee(t, e.id);
      requireVersion(existing?.version.value, input.expectedVersion);
      if (existing) {
        if (!existing.history.latest.value.workplaceId.equals(workplace.id)) {
          if (!deps.validateWorkplaceTransfer) throw new D.ValidationError("employment_workplace_change_not_supported");
          await deps.validateWorkplaceTransfer(actor, {
            employeeId: e.id.value,
            fromWorkplaceId: existing.history.latest.value.workplaceId.value,
            toWorkplaceId: workplace.id.value,
            effectiveFrom: effective.value,
          });
        }
        if (!effective.isAfter(D.CalendarDate.of(deps.time.dateAt(deps.clock.now(), workplace.timeZone.value))))
          throw new D.ValidationError("revision_must_be_future");
        existing.change(effective, terms, now());
        tx.employmentHistories.update(existing);
        recordChanges(tx, actor, existing);
      } else {
        if (!effective.equals(e.hireDate)) throw new D.ValidationError("employment_must_start_at_hire");
        const h = D.EmploymentHistory.start({ employeeId: e.id, tenantId: t, hireDate: e.hireDate, terms, now: now() });
        tx.employmentHistories.add(h);
        recordChanges(tx, actor, h);
      }
      tx.revision.expect(t, revision);
      await tx.commit();
      return this.getEmployment(actor, id);
    },
    async getEmployment(actor: Actor, id: string) {
      const eid = D.EmployeeId.of(id);
      actor.membership.authorize("member.view", { employeeId: eid });
      const tx = deps.uow.begin();
      await employee(tx, actor, id);
      const h = await tx.employmentHistories.findByEmployee(actor.membership.tenantId, eid);
      return h
        ? {
            employeeId: id,
            version: h.version.value,
            entries: h.history.entries.map((e) => ({
              effectiveFrom: e.effectiveFrom.value,
              workplaceId: e.value.workplaceId.value,
              departmentId: e.value.departmentId?.value ?? null,
              jobTitle: e.value.jobTitle?.value ?? null,
              employmentType: e.value.employmentType.value,
            })),
          }
        : null;
    },
    async getPersonnel(actor: Actor, id: string) {
      actor.membership.authorize("personnel.view");
      if (!deps.personnelEnabled) throw new D.ConflictError("personnel_encryption_unavailable");
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, id),
        p = await tx.personnelRecords.findByEmployee(actor.membership.tenantId, e.id);
      return p ? personnelDto(p) : null;
    },
    async setPersonnel(
      actor: Actor,
      id: string,
      input: {
        statutoryDetails?: D.StatutoryPersonnelInput | null | undefined;
        birthDate: string | null;
        gender: string | null;
        address: string | null;
        retireReason: string | null;
        expectedVersion: number | null;
      },
    ) {
      actor.membership.authorize("personnel.manage");
      if (!deps.personnelEnabled) throw new D.ConflictError("personnel_encryption_unavailable");
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, id),
        existing = await tx.personnelRecords.findByEmployee(actor.membership.tenantId, e.id);
      requireVersion(existing?.version.value, input.expectedVersion);
      const p =
        existing ?? D.PersonnelRecord.create({ employeeId: e.id, tenantId: actor.membership.tenantId, now: now() });
      p.update(
        {
          ...(input.statutoryDetails === undefined
            ? {}
            : {
                statutoryDetails:
                  input.statutoryDetails === null ? null : D.StatutoryPersonnelDetails.of(input.statutoryDetails),
              }),
          birthDate: input.birthDate === null ? null : D.CalendarDate.of(input.birthDate),
          gender: input.gender === null ? null : D.Gender.of(input.gender),
          address: input.address === null ? null : D.PostalAddress.of(input.address),
          retireReason: input.retireReason === null ? null : D.RetireReason.of(input.retireReason),
        },
        now(),
      );
      const events = p.pullEvents();
      if (events.length === 0) return existing ? personnelDto(p) : null;
      if (existing) tx.personnelRecords.update(p);
      else tx.personnelRecords.add(p);
      for (const event of events)
        tx.audit.append(D.auditRecordFromEvent(actor.membership.tenantId, actor.userId, event, actor.auditContext));
      await tx.commit();
      return this.getPersonnel(actor, id);
    },
  };
}
export type Organization = ReturnType<typeof createOrganization>;
