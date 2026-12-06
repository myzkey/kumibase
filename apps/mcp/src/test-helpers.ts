import type { Session } from "./session.ts";
export const exampleSession = (): Session => ({
  version: 1,
  baseUrl: "http://127.0.0.1:18793",
  tenantId: "11111111-1111-4111-8111-111111111111",
  userId: "22222222-2222-4222-8222-222222222222",
  cookie: "kumibase.session_token=public-test-cookie.signature",
  expiresAt: Date.now() + 3600_000,
});
