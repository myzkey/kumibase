import type { MailSender } from "@kumibase/platform-application";
import { ConflictError } from "@kumibase/platform-domain";

export type MailConfig = { endpoint?: string; token?: string; from?: string };

/** 自社SMTPゲートウェイ等へのHTTP送信。秘密や本文はログに記録しない。 */
export function configuredMail(config: MailConfig, send: typeof fetch = fetch): MailSender {
  if (!config.endpoint)
    return {
      configured: false,
      async send() {
        throw new ConflictError("mail_not_configured");
      },
    };
  let url: URL;
  try {
    url = new URL(config.endpoint);
  } catch {
    throw new Error("invalid mail endpoint");
  }
  if (url.username || url.password) throw new Error("mail credentials must use the token setting");
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  )
    throw new Error("mail endpoint requires HTTPS");
  if (!config.from || !/^[^\s@]+@[^\s@]+$/.test(config.from) || /[\r\n]/.test(config.from))
    throw new Error("valid mail sender is required");
  return {
    configured: true,
    async send(message) {
      const response = await send(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        headers: {
          "content-type": "application/json",
          ...(config.token ? { authorization: `Bearer ${config.token}` } : {}),
        },
        body: JSON.stringify({ from: config.from, ...message }),
      });
      // 不確定な外部送信の自動再試行をしない。ゲートウェイ側の冪等性が別途必要。
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("mail_delivery_failed");
      }
      await response.body?.cancel();
    },
  };
}
