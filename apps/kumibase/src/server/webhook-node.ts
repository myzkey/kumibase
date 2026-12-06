import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";

import type { WebhookSender } from "@kumibase/platform-application";
import { webhookUrl } from "@kumibase/platform-domain";

const privateNetworks = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  privateNetworks.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
] as const)
  privateNetworks.addSubnet(address, prefix, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
export function publicAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4
    ? !privateNetworks.check(address, "ipv4")
    : family === 6 && globalV6.check(address, "ipv6") && !privateNetworks.check(address, "ipv6");
}
export function createNodeWebhookSender(hosts: readonly string[]): WebhookSender {
  return {
    async send(input) {
      const url = new URL(webhookUrl(input.url, hosts));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const addresses = await Promise.race([
        lookup(url.hostname, { all: true }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("webhook_dns_timeout")), 2000);
        }),
      ]).finally(() => clearTimeout(timer));
      if (!addresses.length || addresses.some((entry) => !publicAddress(entry.address)))
        throw new Error("webhook_address_denied");
      const selected = addresses[0]!;
      return new Promise<number>((resolve, reject) => {
        const req = request(
          url,
          {
            method: "POST",
            headers: input.headers,
            agent: false,
            family: selected.family,
            signal: AbortSignal.timeout(5000),
            lookup: (_host, _options, done) => done(null, selected.address, selected.family),
          },
          (response) => {
            const status = response.statusCode ?? 0;
            response.destroy();
            resolve(status);
          },
        );
        req.once("error", () => reject(new Error("webhook_network_error")));
        req.end(input.body);
      });
    },
  };
}
