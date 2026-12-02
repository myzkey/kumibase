import { Timestamp } from "@kumibase/platform-domain";

import type { Row } from "./executor.ts";

export class RowShapeError extends Error {}
export function str(row: Row, key: string): string {
  const v = row[key];
  if (typeof v === "string") return v;
  throw new RowShapeError(`column ${key} is not a string`);
}
export function strOrNull(row: Row, key: string): string | null {
  return row[key] === null ? null : str(row, key);
}
export function num(row: Row, key: string): number {
  const v = row[key];
  const n = typeof v === "number" ? v : typeof v === "bigint" || (typeof v === "string" && v !== "") ? Number(v) : NaN;
  if (Number.isFinite(n)) return n;
  throw new RowShapeError(`column ${key} is not a number`);
}
export function numOrNull(row: Row, key: string): number | null {
  return row[key] === null ? null : num(row, key);
}
export function bool(row: Row, key: string): boolean {
  const n = num(row, key);
  if (n !== 0 && n !== 1) throw new RowShapeError(`column ${key} is not a boolean`);
  return n === 1;
}
export const ts = (row: Row, key: string) => Timestamp.of(num(row, key));
export const tsOrNull = (row: Row, key: string) => {
  const n = numOrNull(row, key);
  return n === null ? null : Timestamp.of(n);
};
export function object(value: unknown): Row {
  if (typeof value === "object" && value !== null && !Array.isArray(value))
    return Object.fromEntries(Object.entries(value));
  throw new RowShapeError("expected an object");
}
export function json(row: Row, key: string): unknown {
  return JSON.parse(str(row, key));
}
export function stringArray(row: Row, key: string): string[] {
  const parsed = json(row, key);
  if (Array.isArray(parsed) && parsed.every((v) => typeof v === "string")) return parsed;
  throw new RowShapeError(`column ${key} is not a string array`);
}
