import { Sha256Hex, Timestamp, ValidationError } from "@kumibase/platform-domain";

export type CalculationManifestData = {
  schemaVersion: 1;
  ruleVersion: string;
  inputHash: string;
  capturedAt: number;
  inputVersions: readonly string[];
  inputData?: string;
};

/** 法令/入力集合を特定する。計算結果だけを保存した旧版はnullで区別する。 */
export class CalculationManifest {
  private constructor(readonly data: Readonly<CalculationManifestData>) {}

  static of(input: {
    ruleVersion: string;
    inputHash: Sha256Hex;
    capturedAt: Timestamp;
    inputVersions: readonly string[];
    inputData?: string;
  }): CalculationManifest {
    if (
      !input.ruleVersion ||
      input.ruleVersion.length > 200 ||
      input.inputVersions.length > 10000 ||
      input.inputVersions.some((v) => !v || v.length > 300)
    )
      throw new ValidationError("invalid_calculation_manifest");
    if (input.inputData !== undefined) {
      if (new TextEncoder().encode(input.inputData).length > 1_000_000)
        throw new ValidationError("calculation_input_too_large");
      let raw: unknown;
      try {
        raw = JSON.parse(input.inputData);
      } catch {
        throw new ValidationError("invalid_calculation_input");
      }
      if (raw === null || typeof raw !== "object" || Array.isArray(raw))
        throw new ValidationError("invalid_calculation_input");
    }
    return new CalculationManifest(
      Object.freeze({
        schemaVersion: 1,
        ruleVersion: input.ruleVersion,
        inputHash: input.inputHash.value,
        capturedAt: input.capturedAt.value,
        ...(input.inputData === undefined ? {} : { inputData: input.inputData }),
        inputVersions: Object.freeze([...input.inputVersions]),
      }),
    );
  }

  static fromJSON(raw: unknown): CalculationManifest {
    if (
      raw === null ||
      typeof raw !== "object" ||
      !("schemaVersion" in raw) ||
      raw.schemaVersion !== 1 ||
      !("ruleVersion" in raw) ||
      typeof raw.ruleVersion !== "string" ||
      !("inputHash" in raw) ||
      typeof raw.inputHash !== "string" ||
      !("capturedAt" in raw) ||
      typeof raw.capturedAt !== "number" ||
      !("inputVersions" in raw) ||
      !Array.isArray(raw.inputVersions) ||
      raw.inputVersions.some((v: unknown) => typeof v !== "string")
    )
      throw new ValidationError("invalid_calculation_manifest");
    const versions: string[] = [];
    for (const v of raw.inputVersions) {
      if (typeof v !== "string") throw new ValidationError("invalid_calculation_manifest");
      versions.push(v);
    }
    return CalculationManifest.of({
      ruleVersion: raw.ruleVersion,
      inputHash: Sha256Hex.of(raw.inputHash),
      capturedAt: Timestamp.of(raw.capturedAt),
      inputVersions: versions,
      ...("inputData" in raw && typeof raw.inputData === "string" ? { inputData: raw.inputData } : {}),
    });
  }
  async verifyInput(): Promise<void> {
    if (this.data.inputData === undefined) return;
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(this.data.inputData)));
    const hash = [...bytes].map((v) => v.toString(16).padStart(2, "0")).join("");
    if (hash !== this.data.inputHash) throw new ValidationError("calculation_input_hash_mismatch");
  }
  toJSON(): CalculationManifestData {
    return { ...this.data, inputVersions: [...this.data.inputVersions] };
  }
}
