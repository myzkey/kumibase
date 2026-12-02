import type { IdempotencyRepository } from "@kumibase/platform-application";
import { Sha256Hex, UserId } from "@kumibase/platform-domain";

import { insert, read, type RepositoryContext } from "./repository-context.ts";
import { str, ts } from "./row.ts";
export function idempotencyRepository(c: RepositoryContext): IdempotencyRepository {
  return {
    async find(t, u, key) {
      const [r] = await read(c, t, 'SELECT * FROM idempotency_keys WHERE tenant_id = ? AND user_id = ? AND "key" = ?', [
        u.value,
        key,
      ]);
      return r
        ? {
            key: str(r, "key"),
            userId: UserId.of(str(r, "user_id")),
            requestHash: Sha256Hex.of(str(r, "request_hash")),
            response: str(r, "response"),
            createdAt: ts(r, "created_at"),
          }
        : null;
    },
    add(t, r) {
      insert(c, t, "idempotency_keys", {
        tenant_id: t.value,
        user_id: r.userId.value,
        key: r.key,
        request_hash: r.requestHash.value,
        response: r.response,
        created_at: r.createdAt.value,
      });
    },
  };
}
