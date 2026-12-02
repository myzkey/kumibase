import { validateAgreementConditions, type AgreementConditions } from "@kumibase/attendance-compliance";
import {
  type TenantId,
  type Timestamp,
  type UserId,
  type Version,
  ValidationError,
  requireText,
} from "@kumibase/platform-domain";

import type { Agreement36Id } from "../shared/values.ts";

type Input = {
  tenantId: TenantId;
  agreementId: Agreement36Id;
  version: Version;
  conditions: unknown;
  reference: string;
  reason: string;
  recordedAt: Timestamp;
  recordedBy: UserId;
};

/** A revision is immutable evidence; latest selects a projection without rewriting prior agreement conditions. */
export class AgreementConditionsRecord {
  private constructor(
    readonly tenantId: TenantId,
    readonly agreementId: Agreement36Id,
    readonly version: Version,
    private readonly capturedConditions: AgreementConditions,
    readonly reference: string,
    readonly reason: string,
    readonly recordedAt: Timestamp,
    readonly recordedBy: UserId,
  ) {}
  static create(input: Input): AgreementConditionsRecord {
    let conditions: AgreementConditions;
    try {
      conditions = validateAgreementConditions(input.conditions);
    } catch (error) {
      if (error instanceof RangeError) throw new ValidationError("invalid_agreement_conditions");
      throw error;
    }
    return new AgreementConditionsRecord(
      input.tenantId,
      input.agreementId,
      input.version,
      conditions,
      requireText(input.reference, "agreement_conditions_reference", 1000),
      requireText(input.reason, "agreement_conditions_reason", 1000),
      input.recordedAt,
      input.recordedBy,
    );
  }
  static reconstitute(input: Input): AgreementConditionsRecord {
    return AgreementConditionsRecord.create(input);
  }
  get conditions(): AgreementConditions {
    return this.capturedConditions;
  }
  toJSON() {
    return {
      tenantId: this.tenantId.value,
      agreementId: this.agreementId.value,
      version: this.version.value,
      conditions: {
        generalDailyOvertimeSeconds: this.conditions.generalDailyOvertimeSeconds,
        specialDailyOvertimeSeconds: this.conditions.specialDailyOvertimeSeconds,
        employeeIds: this.conditions.employeeIds ? [...this.conditions.employeeIds] : null,
        holidayWork: this.conditions.holidayWork
          ? {
              maxDaysPerMonth: this.conditions.holidayWork.maxDaysPerMonth,
              maxSecondsPerDay: this.conditions.holidayWork.maxSecondsPerDay,
              windows: this.conditions.holidayWork.windows.map((window) => ({ start: window.start, end: window.end })),
            }
          : null,
      },
      reference: this.reference,
      reason: this.reason,
      recordedAt: this.recordedAt.value,
      recordedBy: this.recordedBy.value,
    };
  }
}
export interface AgreementConditionsRepository {
  latest(tenantId: TenantId, agreementId: Agreement36Id): Promise<AgreementConditionsRecord | null>;
  history(tenantId: TenantId, agreementId: Agreement36Id): Promise<AgreementConditionsRecord[]>;
  add(record: AgreementConditionsRecord): void;
}
