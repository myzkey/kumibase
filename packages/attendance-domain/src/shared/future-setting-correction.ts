import type { Timestamp, UserId } from "@kumibase/platform-domain";

/** Append-only evidence for a correction to a not-yet-effective setting. */
export type FutureSettingCorrection = { by: UserId; reason: string; at: Timestamp };
