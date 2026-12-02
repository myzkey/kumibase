import { describe, expect, it } from "vitest";

import { makeProblem, problemHeadersFor } from "../problem.ts";
import { assertProblemResponse } from "./problem-response.ts";

const baseUrl = "https://kumibase.test";
const body = () => makeProblem(baseUrl, 409, "period_already_closed", "en");
const response = (headers: HeadersInit) => Response.json(body(), { status: 409, headers });
describe("integration error locale assertions", () => {
  it("accepts matching language, dictionary text and cache variation", () => {
    expect(() =>
      assertProblemResponse(response(problemHeadersFor("en")), JSON.stringify(body()), baseUrl, "en"),
    ).not.toThrow();
  });
  it.each(["content-language", "vary"])("detects a missing %s header", (header) => {
    const headers = new Headers(problemHeadersFor("en"));
    headers.delete(header);
    expect(() => assertProblemResponse(response(headers), JSON.stringify(body()), baseUrl, "en")).toThrow(
      header === "vary" ? /accept-language/ : /to be 'en'/,
    );
  });
  it("detects the wrong language or untranslated body even with a valid schema", () => {
    expect(() =>
      assertProblemResponse(response(problemHeadersFor("ja")), JSON.stringify(body()), baseUrl, "en"),
    ).toThrow(/to be 'en'/);
    const text = JSON.stringify(makeProblem(baseUrl, 409, "period_already_closed", "ja"));
    expect(() => assertProblemResponse(response(problemHeadersFor("en")), text, baseUrl, "en")).toThrow(
      /to match object/,
    );
  });
});
