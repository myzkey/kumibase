import * as A from "@kumibase/attendance-domain";
import { createSqlUnitOfWorkFactory, type SqlExecutor } from "@kumibase/db-sql";
import * as P from "@kumibase/platform-domain";

/** Native-backup regression fixture: historical conditions are business evidence, not derived defaults. */
export async function seedMaintenanceAgreement(db: SqlExecutor, rawTenant: string) {
  const tenant = P.TenantId.of(rawTenant),
    stamp = P.Timestamp.of(100),
    user = P.UserId.of(crypto.randomUUID());
  const workplace = P.Workplace.create({
    id: P.WorkplaceId.of(crypto.randomUUID()),
    tenantId: tenant,
    name: P.WorkplaceName.of("復元元事業場"),
    specialMeasure: false,
    timeZone: P.TimeZone.tokyo(),
    now: stamp,
  });
  const agreement = A.OvertimeAgreement.draft({
    id: A.Agreement36Id.of(crypto.randomUUID()),
    tenantId: tenant,
    workplaceId: workplace.id,
    periodStart: P.CalendarDate.of("2026-04-01"),
    limits: A.OvertimeLimits.of({
      generalMonthly: A.WorkDuration.ofHours(45),
      generalAnnual: A.WorkDuration.ofHours(360),
      special: null,
      yearlyVariable: false,
    }),
    now: stamp,
  });
  const records = [1, 2].map((version) =>
    A.AgreementConditionsRecord.create({
      tenantId: tenant,
      agreementId: agreement.id,
      version: P.Version.of(version),
      conditions: {
        generalDailyOvertimeSeconds: version === 1 ? 7200 : 3600,
        specialDailyOvertimeSeconds: null,
        employeeIds: null,
        holidayWork: null,
      },
      reference: `協定原本${version}`,
      reason: `条件確認${version}`,
      recordedAt: P.Timestamp.of(version * 100),
      recordedBy: user,
    }),
  );
  const tx = createSqlUnitOfWorkFactory(db).begin();
  tx.workplaces.add(workplace);
  tx.overtimeAgreements.add(agreement);
  for (const record of records) tx.agreementConditions.add(record);
  await tx.commit();
  return { tenant, agreementId: agreement.id, records };
}
