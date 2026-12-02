/** Published legislation is process-wide data, never a caller's editable configuration. */
export function freezeLawData(value: unknown): void {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freezeLawData(child);
  Object.freeze(value);
}
