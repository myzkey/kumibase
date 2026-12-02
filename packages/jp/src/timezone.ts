import { HOUR, type Seconds } from "@kumibase/datetime";

/** 日本標準時(UTC+9)のオフセット。日本に夏時間は無い */
export const JST_OFFSET: Seconds = 9 * HOUR;

/** 週の起算曜日の既定(就業規則に定めが無ければ日曜から土曜。昭63.1.1 基発1号) */
export const DEFAULT_WEEK_START = 0 as const;
