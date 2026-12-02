import { describe, expect, it } from "vitest";

import { readProblem, identifyProblem } from "./problem.ts";
const BASE = "https://kumibase.test/api/employees";
describe("Problem Details の受信", () => {
  it("type を主識別子にし、相対 URI を応答 URI に対して解決する", () => {
    const problem = readProblem(
      {
        type: "/api/problems/stale_version",
        code: "forbidden",
        status: 409,
        detail: "任意の説明",
        instance: "/instances/123",
        futureExtension: { new: true },
      },
      BASE,
    )!;
    expect(identifyProblem(problem, BASE, 409)).toBe("stale_version");
    expect(problem.instance).toBe("https://kumibase.test/instances/123");
  });
  it("未知の拡張と型の違うメンバーを無視し、type の省略は about:blank にする", () => {
    expect(
      readProblem({ type: 123, status: "400", title: false, detail: [], instance: {}, newField: true }, BASE),
    ).toEqual({ type: "about:blank" });
    expect(readProblem([], BASE)).toBeNull();
  });
  it("同じパスでも別 origin や未知の type を code 拡張で既知の問題に偽装しない", () => {
    for (const type of [
      "https://evil.example/api/problems/forbidden",
      "https://kumibase.test/api/problems/forbidden?other=true",
      "https://example.org/custom-problem",
      "about:blank",
    ]) {
      const problem = readProblem({ type, code: "forbidden", detail: "forbidden" }, BASE)!;
      expect(identifyProblem(problem, BASE, 500)).toBe("http_500");
    }
  });
});
