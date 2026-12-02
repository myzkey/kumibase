import { expect } from "vitest";

import { error as problemSchema } from "../../api/schemas.ts";
import type { Language } from "../../i18n/locale.ts";
import { describeProblem } from "../problem.ts";

/** Run on every failing API integration request, including auth and validation paths. */
export function assertProblemResponse(res: Response, text: string, baseUrl: string, language: Language): void {
  if (res.status < 400) return;
  expect(res.headers.get("content-type")).toMatch(/^application\/problem\+json/);
  expect(res.headers.get("content-language")).toBe(language);
  expect(
    (res.headers.get("vary") ?? "")
      .toLowerCase()
      .split(",")
      .map((part) => part.trim()),
  ).toContain("accept-language");
  const problem = problemSchema.parse(JSON.parse(text));
  expect(problem.status).toBe(res.status);
  expect(problem.type).toBe(`${baseUrl}/api/problems/${problem.code}`);
  expect(problem.instance).toMatch(/^urn:uuid:/);
  expect(problem).toMatchObject(describeProblem(baseUrl, problem.code, language));
}
