import { routes } from "../api/contracts.ts";

// Both response validation and safe log classification use the same anchored contract match.
const contracts = Object.values(routes).map((route) => ({
  route,
  method: route.method.toUpperCase(),
  pattern: new RegExp(
    `^${route.path
      .split(/(\{[^}]+\})/)
      .map((part) => (part.startsWith("{") ? "[^/]+" : part.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")))
      .join("")}$`,
  ),
}));

/** Accept a pathname, never a full URL; returned data comes only from the static API contracts. */
export function findRouteContract(method: string, pathname: string) {
  return contracts.find((contract) => contract.method === method && contract.pattern.test(pathname))?.route;
}
