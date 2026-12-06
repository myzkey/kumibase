import type { WebhookSender } from "@kumibase/platform-application";
import { webhookUrl } from "@kumibase/platform-domain";

export function webhookHosts(value: string | undefined): string[] {
  if (!value) return [];
  const hosts = [
    ...new Set(
      value
        .split(",")
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (hosts.length > 20) throw new Error("invalid_webhook_hosts");
  for (const host of hosts) webhookUrl(`https://${host}/`, hosts);
  return hosts;
}
/** Operators explicitly trust these exact public hosts; no redirects or response bodies are accepted. */
export function createWebhookSender(hosts: readonly string[], fetcher: typeof fetch = fetch): WebhookSender {
  return {
    async send(input) {
      const url = webhookUrl(input.url, hosts);
      const response = await fetcher(url, {
        method: "POST",
        body: input.body,
        headers: input.headers,
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
      });
      await response.body?.cancel();
      return response.status;
    },
  };
}
