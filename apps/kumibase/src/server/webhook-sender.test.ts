import { createHmac } from "node:crypto";

import { signWebhook } from "@kumibase/platform-application";
import { webhookUrl } from "@kumibase/platform-domain";
import { describe, expect, it, vi } from "vitest";

import { publicAddress } from "./webhook-node.ts";
import { createWebhookSender, webhookHosts } from "./webhook-sender.ts";

describe("outbound webhook network boundary", () => {
  it("signs the timestamp and exact raw body with an independent HMAC implementation", async () => {
    const body = '{"id":"public-test-event"}',
      secret = "public-test-signing-secret",
      timestamp = 1775001600;
    expect(await signWebhook(secret, timestamp, body)).toBe(
      `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`,
    );
    expect(await signWebhook(secret, timestamp, body + " ")).not.toBe(await signWebhook(secret, timestamp, body));
  });
  it("uses an operator-controlled exact allowlist, without credentials, query strings or arbitrary ports", () => {
    const allowed = webhookHosts("HOOKS.example.com, hooks.example.com");
    expect(allowed).toEqual(["hooks.example.com"]);
    expect(webhookUrl("https://hooks.example.com/events", allowed)).toBe("https://hooks.example.com/events");
    for (const url of [
      "https://hooks.example.com.evil.test/events",
      "https://evil.hooks.example.com/events",
      "https://user:pass@hooks.example.com/events",
      "https://hooks.example.com:8443/events",
      "https://hooks.example.com/events?token=private",
      "https://hooks.example.com/events#fragment",
      "http://hooks.example.com/events",
      "https://127.0.0.1/events",
    ])
      expect(() => webhookUrl(url, allowed)).toThrow("invalid_webhook_url");
    expect(() => webhookHosts("*.example.com")).toThrow("invalid_webhook_url");
  });
  it.each([
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "192.168.0.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "192.0.2.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
    "fe80::1",
    "2001:db8::1",
    "2001:0000:0000:0000:0000:0000:0000:0001",
    "2001:2::1",
    "192.88.99.1",
    "2002:7f00:1::",
  ])("rejects private, reserved and transition address %s", (address) => expect(publicAddress(address)).toBe(false));
  it.each(["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111", "2001:4860:4860::8888"])(
    "accepts public destination %s",
    (address) => expect(publicAddress(address)).toBe(true),
  );
  it("does not follow redirects, bounds the request and cancels the response body", async () => {
    let cancelled = false;
    const fetcher = vi.fn<typeof fetch>(
      async () =>
        new Response(
          new ReadableStream({
            cancel() {
              cancelled = true;
            },
          }),
          { status: 302, headers: { location: "http://127.0.0.1/private" } },
        ),
    );
    const sender = createWebhookSender(["hooks.example.com"], fetcher);
    expect(
      await sender.send({
        url: "https://hooks.example.com/events",
        body: "{}",
        headers: { "x-kumibase-signature": "public-test" },
      }),
    ).toBe(302);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "POST", redirect: "manual" });
    expect(fetcher.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(cancelled).toBe(true);
  });
});
