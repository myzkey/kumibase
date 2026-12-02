import { expect, it } from "vitest";

import { routes } from "./contracts.ts";
import fixture from "./fixtures/v04-fixed-client.json" with { type: "json" };
import { openapiDocument } from "./openapi.ts";
import { input } from "./schemas.ts";

// 0.4の通常固定勤務クライアントの既知JSONを固定する。法的前提の未確認制度や
// 自動休憩控除を受理し続ける契約にはしない。実配布済みの旧バイナリ試験とは区別する。
it("旧固定勤務の入力に新規項目を要求せず、既知の応答フィールドと操作パスを保つ", () => {
  expect(input.register.safeParse(fixture.inputs.register).success).toBe(true);
  expect(input.invite.safeParse(fixture.inputs.invite).success).toBe(true);
  expect(input.system.safeParse(fixture.inputs.system).success).toBe(true);
  expect(input.rule.safeParse(fixture.inputs.rule).success).toBe(true);
  expect(input.calendar.safeParse(fixture.inputs.calendar).success).toBe(true);
  expect(input.assignment.safeParse(fixture.inputs.assignment).success).toBe(true);
  expect(input.personnel.safeParse(fixture.inputs.personnel).success).toBe(true);
  expect(input.punch.safeParse(fixture.inputs.punch).success).toBe(true);
  const document = openapiDocument();
  const resolve = (schema: unknown): unknown =>
    schema && typeof schema === "object" && "$ref" in schema && typeof schema.$ref === "string"
      ? document.components?.schemas?.[schema.$ref.split("/").at(-1)!]
      : schema;
  for (const [name, fields] of Object.entries(fixture.outputs)) {
    const schema = document.components?.schemas?.[name];
    expect(schema).toMatchObject({ type: "object" });
    if (!schema || !("properties" in schema) || !schema.properties) throw new Error("response schema missing");
    for (const [field, type] of Object.entries(fields))
      expect(resolve(schema.properties[field])).toMatchObject({ type });
  }
  for (const [operation, path] of Object.entries(fixture.operations))
    expect(Object.values(routes).find((route) => route.operationId === operation)?.path).toBe(path);
});
