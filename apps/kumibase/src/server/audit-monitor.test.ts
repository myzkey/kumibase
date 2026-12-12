import { createSqlUnitOfWorkFactory } from "@kumibase/db-sql";
import { openSqlite } from "@kumibase/db-sqlite/node";
import { createPlatform } from "@kumibase/platform-application";
import { SetupToken, TokenHash } from "@kumibase/platform-domain";
import { vi } from "vitest";
import { expect, it } from "vitest";

import { monitorAudit } from "./audit-monitor.ts";
import type { RuntimeDiagnosticReporter } from "./runtime-diagnostic.ts";
import { tokenHashVerifier } from "./token-verifier.ts";

it("改変を定期検知し、同じ状態の二重通知をDBのclaimで抑える", async () => {
  const db = openSqlite(":memory:");
  db.migrate();
  const uow = createSqlUnitOfWorkFactory(db.executor),
    sent: string[] = [];
  const mail = {
    async send(m: { text: string }) {
      sent.push(m.text);
    },
  };
  const platform = createPlatform({
    tokenHashes: tokenHashVerifier,
    uow,
    clock: { now: () => 100 },
    ids: { next: () => crypto.randomUUID() },
    mail,
    auth: {
      async createPasswordUser() {
        return { userId: crypto.randomUUID() };
      },
    },
    config: {
      baseUrl: "http://localhost",
      tenancy: "single",
      setupTokenHash: (await TokenHash.digest(SetupToken.of("review-test-token"))).value,
    },
  });
  try {
    const setup = await platform.setup.bootstrap({
      setupToken: "review-test-token",
      tenantName: "Company",
      adminEmail: "admin@example.test",
    });
    await platform.audit.seal(setup.tenantId);
    db.client.exec("DROP TRIGGER audit_events_seal_only");
    db.client.prepare("UPDATE audit_events SET data='{}' WHERE seq=1").run();
    const input = {
      diagnostic: vi.fn<RuntimeDiagnosticReporter>(),
      platform,
      uow,
      db: db.executor,
      mail,
      alertEmail: "admin@example.test",
      now: 1000,
    };
    await expect(monitorAudit(input)).rejects.toThrow("audit_health_check_failed");
    await expect(monitorAudit(input)).rejects.toThrow("audit_health_check_failed");
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toContain("token");
  } finally {
    db.close();
  }
});

async function monitorFixture() {
  const db = openSqlite(":memory:");
  db.migrate();
  const uow = createSqlUnitOfWorkFactory(db.executor);
  const platform = createPlatform({
    tokenHashes: tokenHashVerifier,
    uow,
    clock: { now: () => 100 },
    ids: { next: () => crypto.randomUUID() },
    auth: {
      async createPasswordUser() {
        return { userId: crypto.randomUUID() };
      },
    },
    mail: { async send() {} },
    config: {
      baseUrl: "http://localhost",
      tenancy: "single",
      setupTokenHash: (await TokenHash.digest(SetupToken.of("monitor-fixture-token"))).value,
    },
  });
  const setup = await platform.setup.bootstrap({
    setupToken: "monitor-fixture-token",
    tenantName: "Monitor",
    adminEmail: "monitor@example.test",
  });
  return { db, uow, platform, tenantId: setup.tenantId };
}
it.each(["seal", "verify", "invalid", "stale"] as const)(
  "監査健康異常%sは通知後にも拒否し、既存claimでも正常扱いしない",
  async (mode) => {
    const f = await monitorFixture(),
      sent: string[] = [];
    try {
      const audit = { ...f.platform.audit };
      if (mode === "seal")
        audit.seal = async () => {
          throw new Error("seal failed");
        };
      if (mode === "verify")
        audit.verify = async () => {
          throw new Error("verify failed");
        };
      if (mode === "invalid") audit.verify = async () => ({ ok: false, sealed: 0, unsealed: 0 });
      if (mode === "stale") audit.seal = async () => 0;
      const input = {
        diagnostic: vi.fn<RuntimeDiagnosticReporter>(),
        platform: { ...f.platform, audit },
        uow: f.uow,
        db: f.db.executor,
        mail: {
          async send(message: { text: string }) {
            sent.push(message.text);
          },
        },
        alertEmail: "admin@example.test",
        now: 1000,
      };
      await expect(monitorAudit(input)).rejects.toThrow("audit_health_check_failed");
      await expect(monitorAudit(input)).rejects.toThrow("audit_health_check_failed");
      expect(sent).toHaveLength(1);
    } finally {
      f.db.close();
    }
  },
);
it("R2失敗を健康異常とし、メール失敗claimを解除して次回に再送する", async () => {
  const f = await monitorFixture();
  let attempts = 0;
  try {
    const input = {
      diagnostic: vi.fn<RuntimeDiagnosticReporter>(),
      platform: f.platform,
      uow: f.uow,
      db: f.db.executor,
      mail: {
        async send() {
          attempts++;
          if (attempts === 1) throw new Error("delivery failed");
        },
      },
      alertEmail: "admin@example.test",
      now: 1000,
      archive: async () => {
        throw new Error("R2 unavailable");
      },
    };
    await expect(monitorAudit(input)).rejects.toThrow("audit_health_check_failed");
    expect(f.db.client.prepare("SELECT count(*) AS n FROM operational_alerts").get()).toEqual({ n: 0 });
    await expect(monitorAudit(input)).rejects.toThrow("audit_health_check_failed");
    await expect(monitorAudit(input)).rejects.toThrow("audit_health_check_failed");
    expect(attempts).toBe(2);
    expect(f.db.client.prepare("SELECT count(*) AS n FROM operational_alerts").get()).toEqual({ n: 1 });
  } finally {
    f.db.close();
  }
});
