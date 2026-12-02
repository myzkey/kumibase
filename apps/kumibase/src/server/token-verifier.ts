import { timingSafeEqual } from "node:crypto";

import type { TokenHashVerifier } from "@kumibase/platform-application";

/** 固定長の検証済みSHA-256のみを受ける。Node/Workers nodejs_compatのネイティブ比較。 */
export const tokenHashVerifier: TokenHashVerifier = {
  matches(expected, supplied) {
    const utf8 = new TextEncoder();
    return timingSafeEqual(utf8.encode(expected.value), utf8.encode(supplied.value));
  },
};
