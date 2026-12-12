import type { SqlExecutor } from "@kumibase/db-sql";
import type { Platform, UnitOfWorkFactory, MailSender } from "@kumibase/platform-application";
import { TenantId } from "@kumibase/platform-domain";

import type { AuditArchiver } from "./audit-archive.ts";
import type { RuntimeDiagnosticReporter } from "./runtime-diagnostic.ts";

/** 定期検証・滞留検知。通知のclaimをDBに保持しCron重複起動を抑制する。 */
export async function monitorAudit(input: {
  platform: Platform;
  uow: UnitOfWorkFactory;
  db: SqlExecutor;
  mail: MailSender;
  alertEmail?: string;
  now: number;
  archive?: AuditArchiver;
  diagnostic: RuntimeDiagnosticReporter;
}): Promise<void> {
  let healthFailures = 0;
  for (const tenant of await input.uow.begin().tenants.listAll()) {
    const id = TenantId.of(tenant.id.value);
    let failed = false;
    try {
      await input.platform.audit.seal(id.value);
    } catch (error) {
      failed = true;
      input.diagnostic({ event: "audit_sealing_failed", level: "error", error });
    }
    let verification;
    try {
      verification = await input.platform.audit.verify(id.value);
    } catch (error) {
      failed = true;
      input.diagnostic({ event: "audit_verification_failed", level: "error", error });
    }
    let archiveFailed = false;
    if (input.archive && !failed && verification?.ok) {
      try {
        await input.archive({ tenantId: id, audit: input.uow.begin().audit });
      } catch (error) {
        failed = true;
        archiveFailed = true;
        input.diagnostic({ event: "audit_archive_failed", level: "error", error });
      }
    }
    const oldest = (await input.uow.begin().audit.listUnsealed(id, 1))[0];
    const stale = oldest !== undefined && oldest.occurredAt.value < input.now - 300;
    if (!failed && verification?.ok && !stale) continue;
    healthFailures++;
    // 同じ状態でも1日1回まで再通知。秘密/個人データは本文に載せない。
    const key = `audit:${Math.floor(input.now / 86400)}:${archiveFailed ? "archive" : (verification?.brokenAt ?? "pending")}`;
    const scope = { tenantId: id.value };
    const old = await input.db.read(
      scope,
      "SELECT alert_key FROM operational_alerts WHERE tenant_id = ? AND alert_key = ?",
      [id.value, key],
    );
    if (old.length) continue;
    try {
      await input.db.commit(scope, [
        {
          sql: "INSERT INTO operational_alerts (tenant_id,alert_key,created_at) VALUES (?,?,?)",
          params: [id.value, key, input.now],
        },
      ]);
    } catch {
      continue;
    }
    if (input.alertEmail && input.mail.configured !== false) {
      try {
        await input.mail.send({
          to: input.alertEmail,
          subject: "Kumibase 監査ログの確認が必要です",
          text: `テナント ${id.value} の監査の封印・検証または保存が完了していません。管理画面の監査検証とサーバーの状態を確認してください。`,
        });
      } catch (error) {
        // 失敗時は次回再送できるようclaimを解除する。
        await input.db.commit(scope, [
          { sql: "DELETE FROM operational_alerts WHERE tenant_id = ? AND alert_key = ?", params: [id.value, key] },
        ]);
        input.diagnostic({ event: "audit_alert_delivery_failed", level: "error", error });
      }
    } else input.diagnostic({ event: "audit_attention_required", level: "error" });
  }
  if (healthFailures) throw new Error("audit_health_check_failed");
}
