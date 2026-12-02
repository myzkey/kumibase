import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/auth-schema.ts", "./src/platform-schema.ts", "./src/business-schema.ts", "./src/operation-schema.ts"],
  out: "./migrations",
});
