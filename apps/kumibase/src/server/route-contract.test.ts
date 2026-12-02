import { describe, expect, it } from "vitest";

import { routes } from "../api/contracts.ts";
import { findRouteContract } from "./route-contract.ts";

describe("HTTP契約の照合", () => {
  it("同じパスでもmethodで読取りと変更を区別する", () => {
    const path = "/api/attendance/agreements/private-id/conditions";
    expect(findRouteContract("GET", path)).toBe(routes.agreementConditionHistory);
    expect(findRouteContract("POST", path)).toBe(routes.saveAgreementConditions);
    expect(findRouteContract("DELETE", path)).toBeUndefined();
  });
  it.each([
    "/prefix/api/attendance/agreements/private-id/conditions",
    "/api/attendance/agreements/private-id/conditions/suffix",
    "/api/attendance/agreements//conditions",
    "/api/attendance/agreements/private/id/conditions",
    "/xwell-known/kumibase",
    "/.well-known/kumibase/suffix",
  ])("契約にないパス%sを既知の操作へ分類しない", (path) => {
    expect(findRouteContract("GET", path)).toBeUndefined();
  });
  it("リテラルのドットと利用者の可変部分を区別する", () => {
    expect(findRouteContract("GET", "/.well-known/kumibase")).toBe(routes.discovery);
    const route = findRouteContract("GET", "/api/attendance/agreements/secret-user-data/conditions");
    expect(route?.path).toBe("/api/attendance/agreements/{id}/conditions");
    expect(JSON.stringify(route)).not.toContain("secret-user-data");
  });
});
