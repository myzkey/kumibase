import type { Actor, Clock, IdGenerator, UnitOfWork } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

export const SCOPE_CONDITIONS = [
  "generalIndustry",
  "ordinaryWorkers",
  "noOtherEmployerHours",
  "weeklyHoliday",
  "hireDateLeave",
] as const;
export type ScopeConditions = Record<(typeof SCOPE_CONDITIONS)[number], boolean>;
type Deps = {
  uow: { begin(): Pick<UnitOfWork, "workplaces" | "audit" | "idempotency" | "revision" | "commit"> };
  clock: Clock;
  ids: IdGenerator;
};
const hash = async (text: string) =>
  P.Sha256Hex.of(
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""),
  );
export function createSupportedScope(deps: Deps) {
  const readState = async (actor: Actor, workplaceId: string) => {
    const tx = deps.uow.begin(),
      id = P.WorkplaceId.of(workplaceId),
      t = actor.membership.tenantId;
    if (!(await tx.workplaces.findById(t, id))) throw new P.NotFoundError("workplace_not_found");
    const latest = await tx.audit.latestForSubject(t, P.AuditSubject.ref("workplace", id), [
      P.AuditAction.of("attendance_scope.confirm"),
      P.AuditAction.of("attendance_scope.revoke"),
    ]);
    const confirmed =
      latest?.action.value === "attendance_scope.confirm" &&
      latest.data.value.scopeVersion === 2 &&
      SCOPE_CONDITIONS.every((k) => latest.data.value[k] === true);
    return {
      workplaceId: id.value,
      confirmed,
      confirmedAt: confirmed ? latest.occurredAt.value : null,
      confirmedBy: confirmed ? (latest.actorUserId?.value ?? null) : null,
      reference: confirmed && typeof latest.data.value.reference === "string" ? latest.data.value.reference : null,
    };
  };
  return {
    async state(actor: Actor, workplaceId: string) {
      actor.membership.authorize("attendance.manage");
      return readState(actor, workplaceId);
    },
    /** Internal attendance context: expose no confirmation reference or actor identity. */
    async check(actor: Actor, workplaceId: string) {
      const result = await readState(actor, workplaceId);
      return { confirmed: result.confirmed };
    },
    async require(actor: Actor, workplaceId: string) {
      const result = await readState(actor, workplaceId);
      if (!result.confirmed) throw new P.ConflictError("supported_scope_confirmation_required");
      return result;
    },
    async record(
      actor: Actor,
      input: {
        workplaceId: string;
        conditions: ScopeConditions;
        reference: string;
        revoke?: boolean;
        idempotencyKey: string;
      },
    ) {
      actor.membership.authorize("attendance.manage");
      if (!input.revoke && !SCOPE_CONDITIONS.every((k) => input.conditions[k]))
        throw new P.ValidationError("unsupported_company_scope");
      const reference = P.requireText(input.reference, "scope_reference", 500),
        id = P.WorkplaceId.of(input.workplaceId),
        t = actor.membership.tenantId;
      if (!/^[A-Za-z0-9._:-]{1,128}$/.test(input.idempotencyKey))
        throw new P.ValidationError("invalid_idempotency_key");
      const key = `scope:${input.idempotencyKey}`,
        requestHash = await hash(
          JSON.stringify({ id: id.value, reference, revoke: input.revoke ?? false, conditions: input.conditions }),
        ),
        tx = deps.uow.begin();
      if (!(await tx.workplaces.findById(t, id))) throw new P.NotFoundError("workplace_not_found");
      const prior = await tx.idempotency.find(t, actor.userId, key);
      if (prior) {
        if (!prior.requestHash.equals(requestHash)) throw new P.ConflictError("idempotency_key_reused");
        return readState(actor, id.value);
      }
      const revision = await tx.revision.read(t),
        at = P.Timestamp.of(deps.clock.now());
      tx.audit.append(
        P.auditRecordFromEvent(
          t,
          actor.userId,
          {
            type: P.AuditAction.of(input.revoke ? "attendance_scope.revoke" : "attendance_scope.confirm"),
            subject: P.AuditSubject.ref("workplace", id),
            occurredAt: at,
            data: P.AuditData.of({ scopeVersion: 2, reference, ...input.conditions }),
          },
          actor.auditContext,
        ),
      );
      tx.idempotency.add(t, {
        key,
        userId: actor.userId,
        requestHash,
        response: JSON.stringify({ workplaceId: id.value }),
        createdAt: at,
      });
      tx.revision.expect(t, revision);
      await tx.commit();
      return readState(actor, id.value);
    },
  };
}
