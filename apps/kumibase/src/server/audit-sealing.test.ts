import { AuditAction, AuditData, AuditSubject, TenantId, Timestamp } from "@kumibase/platform-domain";
import { expect, it } from "vitest";

import { client, integrationHarnesses, SETUP_TOKEN } from "./testing/http.ts";

it("drains the D1 audit backlog under sustained competing sealers without losing or branching records", async () => {
  const make = integrationHarnesses.find(([name]) => name === "D1")![1];
  const h = await make();
  try {
    const setup = await client(h, "198.51.100.101").call("POST", "/api/setup", {
      setupToken: SETUP_TOKEN,
      tenantName: "監査競合試験",
      adminEmail: "admin@example.test",
    });
    expect(setup.status).toBe(201);
    await h.settle();
    const [tenant] = await h.app.uow.begin().tenants.listAll();
    const tenantId = tenant!.id.value;
    const tx = h.app.uow.begin();
    for (let index = 0; index < 48; index++)
      tx.audit.append({
        tenantId: TenantId.of(tenantId),
        actorUserId: null,
        occurredAt: Timestamp.of(1_780_000_000),
        action: AuditAction.of("employee.register"),
        subject: AuditSubject.of(`employee:${crypto.randomUUID()}`),
        data: AuditData.of({ index }),
      });
    await tx.commit();
    const before = await h.app.platform.audit.verify(tenantId);
    const results = await Promise.allSettled(
      Array.from({ length: 32 }, () => h.app.platform.audit.seal(tenantId, { batchSize: 1 })),
    );
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length)
      throw new Error(`D1_sealing_failed: ${failures.length} sealers rejected`, { cause: failures[0]!.reason });
    expect(results.reduce((sum, result) => sum + (result.status === "fulfilled" ? result.value : 0), 0)).toBe(48);
    expect(await h.app.platform.audit.verify(tenantId)).toEqual({
      ok: true,
      sealed: before.sealed + 48,
      unsealed: 0,
    });
  } finally {
    await h.close();
  }
}, 180_000);
