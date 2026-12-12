import { createWorkplaceTransferValidation } from "@kumibase/attendance-application";
import { createAttendance, createSupportedScope } from "@kumibase/attendance-application";
import { createBetterAuth } from "@kumibase/auth-better-auth";
import { createSqlUnitOfWorkFactory, singleTenantExecutor, type SqlExecutor } from "@kumibase/db-sql";
import { createJpRules, isNationalHoliday, absencePolicy, lawRulesOn } from "@kumibase/jp";
import { createIntegrations, type WebhookSender } from "@kumibase/platform-application";
import {
  createPlatform,
  createOrganization,
  type AuthGateway,
  type MailSender,
  type Clock,
} from "@kumibase/platform-application";
import { UnauthenticatedError } from "@kumibase/platform-domain";
import {
  SetupToken,
  TokenHash,
  ValidationError,
  RecordRetentionPolicy,
  RetentionYears,
} from "@kumibase/platform-domain";

import type { AuditArchiver } from "./audit-archive.ts";
import { monitorAudit } from "./audit-monitor.ts";
import { createConsoleDiagnosticReporter } from "./console-runtime-log.ts";
import { createHttpApp } from "./http.ts";
import { personnelCipherFromConfig } from "./personnel-key.ts";
import type { RuntimeDiagnosticReporter } from "./runtime-diagnostic.ts";
import { civilTime } from "./timezone.ts";
import { tokenHashVerifier } from "./token-verifier.ts";
import { createWebhookSender } from "./webhook-sender.ts";

/**
 * 組み立て(composition root)。どの DB・どのメール・どの実行環境かを、ここだけが知る。
 * Node(SQLite・PostgreSQL)と Workers(D1)の入口が、それぞれの部品を渡してこれを呼ぶ。
 */
export type ComposeInput = {
  executor: SqlExecutor;
  webhookHosts?: readonly string[];
  webhookSender?: WebhookSender;
  webhookDispatchOnChange?: boolean;
  /** Better Auth の Drizzle アダプタに渡す */
  auth: { db: object; provider: "pg" | "sqlite"; schema: Record<string, unknown>; transaction: boolean };
  baseUrl: string;
  secret: string;
  personnelKey?: string | undefined;
  clock?: Clock;
  /** 初期登録のトークン(生)。初期登録が済んでいれば undefined でよい */
  setupToken: string | undefined;
  tenancy: "single" | "multi";
  mail: MailSender;
  ipAddressHeaders: string[];
  background: (task: () => Promise<unknown>) => void;
  version: string;
  auditAlertEmail?: string;
  auditArchive?: AuditArchiver;
  diagnostic?: RuntimeDiagnosticReporter;
  requestId?: () => string;
};

export async function compose(input: ComposeInput) {
  const diagnostic = input.diagnostic ?? createConsoleDiagnosticReporter();
  const personnelCipher = await personnelCipherFromConfig(input.personnelKey);
  const executor = input.tenancy === "single" ? singleTenantExecutor(input.executor) : input.executor;
  const uow = createSqlUnitOfWorkFactory(executor, personnelCipher ? { personnelCipher } : {});
  const clock = input.clock ?? { now: () => Math.floor(Date.now() / 1000) },
    ids = { next: () => crypto.randomUUID() };
  const organization = createOrganization({
    uow,
    clock,
    ids,
    time: civilTime,
    personnelEnabled: personnelCipher !== undefined,
    validateWorkplaceTransfer: createWorkplaceTransferValidation({ uow }),
  });
  const attendance = createAttendance({
    uow,
    clock,
    ids,
    supportedScope: createSupportedScope({ uow, clock, ids }),
    retentionPolicy: RecordRetentionPolicy.of(
      RetentionYears.of(
        Math.max(
          5,
          lawRulesOn(civilTime.dateAt(clock.now(), "Asia/Tokyo"), { sme: true, specialMeasureWorkplace: false })
            .recordRetention.years,
        ),
      ),
      RetentionYears.of(
        lawRulesOn(civilTime.dateAt(clock.now(), "Asia/Tokyo"), { sme: true, specialMeasureWorkplace: false })
          .recordRetention.transitionalYears ?? 5,
      ),
    ),
    time: civilTime,
    rules: (profile) => createJpRules(profile).workingTime,
    operationRules: {
      absence: absencePolicy,
      annualLeave: (p) => createJpRules(p).annualLeave,
      overtime: (p) => createJpRules(p).overtimeLimits,
    },
    holidays: {
      isHoliday(date) {
        try {
          return isNationalHoliday(date.value);
        } catch (error) {
          if (error instanceof RangeError) throw new ValidationError("holiday_data_unavailable");
          throw error;
        }
      },
    },
  });
  // 認証と共通基盤は互いを必要とする(ユーザー作成の可否は共通基盤が判定し、ユーザーの作成は認証が行う)。
  // 共通基盤には、あとで作る認証の境界へ委ねる入口を渡す
  let gateway: AuthGateway | undefined;
  const platform = createPlatform({
    tokenHashes: tokenHashVerifier,
    uow,
    time: civilTime,
    auth: {
      lookupUser: (id) => {
        if (!gateway) throw new Error("auth is not ready");
        return gateway.lookupUser?.(id) ?? Promise.resolve(null);
      },
      createPasswordUser: (i) => {
        if (!gateway) throw new Error("auth is not ready");
        return gateway.createPasswordUser(i);
      },
    },
    mail: input.mail,
    clock,
    ids: { next: () => crypto.randomUUID() },
    config: {
      baseUrl: input.baseUrl,
      tenancy: input.tenancy,
      setupTokenHash: input.setupToken ? (await TokenHash.digest(SetupToken.of(input.setupToken))).value : null,
    },
  });
  const auth = createBetterAuth({
    ...input.auth,
    baseUrl: input.baseUrl,
    secret: input.secret,
    mail: input.mail,
    allowsUserCreation: (email) => platform.invitations.allowsUserCreation(email),
    ipAddressHeaders: input.ipAddressHeaders,
    backgroundTask: (p) => input.background(() => p),
    diagnostic: (level: "warn" | "error") => diagnostic({ event: "authentication_diagnostic", level }),
  });
  gateway = auth.gateway;
  const integrations = createIntegrations({
    uow,
    clock,
    tokenHashes: tokenHashVerifier,
    allowedHosts: input.webhookHosts ?? [],
    cipher: personnelCipher,
    sender: input.webhookSender ?? createWebhookSender(input.webhookHosts ?? []),
    resolveOwner: async (userId, tenantId) => {
      const owner = await auth.gateway.lookupUser?.(userId);
      if (!owner) throw new UnauthenticatedError("invalid_integration_token");
      return platform.resolveActor({ userId, email: owner.email }, tenantId);
    },
  });
  const http = createHttpApp({
    integrations,
    webhookDispatchOnChange: input.webhookDispatchOnChange ?? true,
    platform,
    organization,
    attendance,
    auth,
    baseUrl: input.baseUrl,
    background: input.background,
    version: input.version,
    ipAddressHeaders: input.ipAddressHeaders,
    diagnostic,
    ...(input.requestId ? { requestId: input.requestId } : {}),
  });
  const monitorAuditOnly = () =>
    monitorAudit({
      platform,
      uow,
      db: executor,
      mail: input.mail,
      ...(input.auditAlertEmail ? { alertEmail: input.auditAlertEmail } : {}),
      now: clock.now(),
      ...(input.auditArchive ? { archive: input.auditArchive } : {}),
      diagnostic,
    });
  const monitor = async () => {
    const results = await Promise.allSettled([monitorAuditOnly(), integrations.dispatch()]);
    for (const result of results)
      if (result.status === "rejected") throw new Error("maintenance_failed", { cause: result.reason });
  };
  return { http, platform, organization, attendance, auth, uow, monitor, integrations };
}

/** @deprecated テスト/既存利用向けの名前。資格リンクをログへ出さない。 */
export const logMailSender: MailSender = {
  configured: false,
  async send() {
    throw new ValidationError("mail_not_configured");
  },
};
