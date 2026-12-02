import { d1Executor, type D1DatabaseLike } from "@kumibase/poc-db/executors-d1";
import { drizzle } from "drizzle-orm/d1";

import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import * as schema from "./schema-sqlite.ts";
import { executorStore } from "./store.ts";

/** Cloudflare Workers のエントリ(PoC)。1社1インスタンスで、テナントは環境変数で固定する */
type Env = {
  DB: D1DatabaseLike;
  BASE_URL: string;
  AUTH_SECRET: string;
  TENANT_ID: string;
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const store = executorStore(d1Executor(env.DB, env.TENANT_ID), () => env.TENANT_ID);
    const auth = createAuth({
      db: drizzle(env.DB as never),
      provider: "sqlite",
      schema,
      transaction: false,
      store,
      mail: { send: async (m) => console.log(`mail to ${m.to}: ${m.subject}`) },
      baseURL: env.BASE_URL,
      secret: env.AUTH_SECRET,
    });
    return createApp(auth, store, { baseURL: env.BASE_URL, singleTenantId: env.TENANT_ID }).fetch(request);
  },
};
