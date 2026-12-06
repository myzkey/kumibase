import type { LookupAddress } from "node:dns";
import { request } from "node:https";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createNodeWebhookSender } from "./webhook-node.ts";

const dnsLookup = vi.hoisted(() => vi.fn<(hostname: string, options: { all: true }) => Promise<LookupAddress[]>>());
vi.mock("node:dns/promises", () => ({ lookup: dnsLookup }));
vi.mock("node:https", () => ({
  request: vi.fn<() => never>(() => {
    throw new Error("unexpected_network_request");
  }),
}));
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});
const input = { url: "https://hooks.example.com/events", body: "{}", headers: {} };
describe("Node webhook DNS boundary", () => {
  it.each([
    [{ address: "127.0.0.1", family: 4 }],
    [
      { address: "1.1.1.1", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ],
    [{ address: "::ffff:127.0.0.1", family: 6 }],
    [{ address: "2001:0000:0000:0000:0000:0000:0000:0001", family: 6 }],
  ])("rejects every private DNS answer before opening a connection: %j", async (...addresses) => {
    dnsLookup.mockResolvedValue(addresses);
    await expect(createNodeWebhookSender(["hooks.example.com"]).send(input)).rejects.toThrow("webhook_address_denied");
    expect(request).not.toHaveBeenCalled();
  });
  it("bounds DNS resolution without leaking a network request", async () => {
    vi.useFakeTimers();
    dnsLookup.mockImplementation(() => new Promise(() => undefined));
    const pending = createNodeWebhookSender(["hooks.example.com"])
      .send(input)
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await pending).toMatchObject({ message: "webhook_dns_timeout" });
    expect(request).not.toHaveBeenCalled();
  });
});
