export class RuleViolation extends Error {
  constructor(
    readonly code: string,
    readonly field: string | null = null,
  ) {
    super(code);
    this.name = "RuleViolation";
  }
}

export function requireInteger(
  value: number,
  field: string,
  minimum: number,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum)
    throw new RuleViolation("invalid_integer", field);
  return value;
}

/** UI・永続化・通信のどこから入っても、同じUnicodeの文字数で検証する。 */
export function requireText(input: string, field: string, minimum: number, maximum: number): string {
  const characters = Array.from(input);
  const forbidden = characters.some((character) => {
    const unit = character.charCodeAt(0);
    return unit === 127 || (unit < 32 && unit !== 9 && unit !== 10 && unit !== 13);
  });
  if (characters.length < minimum || characters.length > maximum || forbidden)
    throw new RuleViolation("invalid_text", field);
  return input;
}

export function requireUuid(input: string, field: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(input))
    throw new RuleViolation("invalid_identifier", field);
  return input;
}

export function immutableCopy<T>(value: T): Readonly<T> {
  const copy = structuredClone(value);
  const visiting = new WeakSet<object>();
  const freeze = (node: unknown): void => {
    if (node === null || typeof node !== "object" || Object.isFrozen(node)) return;
    if (visiting.has(node)) throw new RuleViolation("cyclic_state");
    if (
      !Array.isArray(node) &&
      Object.getPrototypeOf(node) !== Object.prototype &&
      Object.getPrototypeOf(node) !== null
    )
      throw new RuleViolation("unsupported_state_type");
    visiting.add(node);
    for (const entry of Object.values(node)) freeze(entry);
    visiting.delete(node);
    Object.freeze(node);
  };
  freeze(copy);
  return copy;
}
