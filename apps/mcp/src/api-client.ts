import { isProblemCode } from "@kumibase/api-contract/problem-messages";
import * as schema from "@kumibase/api-contract/schemas";
import type { z } from "zod";

import { McpFailure, type Language } from "./messages.ts";
import type { Session } from "./session.ts";

export type Fetch = typeof globalThis.fetch;
const LIMIT_BYTES = 2 * 1024 * 1024;

export async function readJson(response: Response, signal?: AbortSignal): Promise<unknown> {
  if (Number(response.headers.get("content-length")) > LIMIT_BYTES) {
    await response.body?.cancel();
    throw new McpFailure("response_too_large");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new McpFailure("invalid_response");
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      bytes += item.value.byteLength;
      if (bytes > LIMIT_BYTES) {
        await reader.cancel();
        throw new McpFailure("response_too_large");
      }
      chunks.push(item.value);
    }
    const buffer = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
    try {
      return JSON.parse(new TextDecoder().decode(buffer));
    } catch {
      throw new McpFailure("invalid_response");
    }
  } catch (error) {
    if (error instanceof McpFailure) throw error;
    if (signal?.aborted) throw new McpFailure("cancelled");
    if (error instanceof DOMException && ["AbortError", "TimeoutError"].includes(error.name))
      throw new McpFailure("timed_out");
    throw new McpFailure("request_failed");
  } finally {
    reader.releaseLock();
  }
}

export async function send(fetcher: Fetch, url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  const timeout = AbortSignal.timeout(20_000);
  try {
    const response = await fetcher(url, {
      ...init,
      redirect: "manual",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new McpFailure("redirect_denied");
    }
    return response;
  } catch (error) {
    if (error instanceof McpFailure) throw error;
    if (signal?.aborted) throw new McpFailure("cancelled");
    if (timeout.aborted) throw new McpFailure("timed_out");
    throw new McpFailure("request_failed");
  }
}

export class KumibaseApi {
  constructor(
    readonly session: Session,
    readonly language: Language,
    private readonly fetcher: Fetch = globalThis.fetch,
  ) {}
  private async request<S extends z.ZodType>(
    path: string,
    output: S,
    signal?: AbortSignal,
    body?: unknown,
  ): Promise<z.output<S>> {
    const response = await send(
      this.fetcher,
      `${this.session.baseUrl}${path}`,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          cookie: this.session.cookie,
          origin: this.session.baseUrl,
          "x-kumibase-tenant": this.session.tenantId,
          "accept-language": this.language,
          accept: "application/json, application/problem+json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      signal,
    );
    if (response.status === 401) {
      await response.body?.cancel();
      throw new McpFailure("session_expired", 401);
    }
    if (response.status === 403) {
      await response.body?.cancel();
      throw new McpFailure("forbidden", 403);
    }
    const parsed = await readJson(response, signal);
    if (!response.ok) {
      const error = schema.error.safeParse(parsed);
      throw new McpFailure(
        error.success && isProblemCode(error.data.code) && response.status < 500 ? error.data.code : "request_failed",
        response.status,
      );
    }
    const result = output.safeParse(parsed);
    if (!result.success) throw new McpFailure("invalid_response");
    return result.data;
  }
  async identity(signal?: AbortSignal) {
    const me = await this.request("/api/me", schema.me, signal);
    const membership = me.memberships.find((item) => item.tenantId === this.session.tenantId);
    if (me.user.userId !== this.session.userId || !membership) throw new McpFailure("identity_changed");
    return { user: me.user, membership };
  }
  employees(signal?: AbortSignal) {
    return this.request("/api/employees", schema.employee.array(), signal);
  }
  context(employeeId: string, signal?: AbortSignal) {
    return this.request(`/api/attendance/employees/${employeeId}/context`, schema.context, signal);
  }
  monthly(employeeId: string, workplaceId: string, month: string, signal?: AbortSignal) {
    return this.request(
      `/api/attendance/employees/${employeeId}/monthly?${new URLSearchParams({ workplaceId, month })}`,
      schema.monthly,
      signal,
    );
  }
  daily(employeeId: string, workplaceId: string, date: string, signal?: AbortSignal) {
    return this.request(
      `/api/attendance/employees/${employeeId}/daily?${new URLSearchParams({ workplaceId, date })}`,
      schema.daily,
      signal,
    );
  }
  forecast(
    employeeId: string,
    workplaceId: string,
    month: string,
    signal?: AbortSignal,
    plans?: { date: string; seconds: number }[],
  ) {
    return this.request(
      `/api/attendance/employees/${employeeId}/flex-forecast?${new URLSearchParams({ workplaceId, month })}`,
      schema.flexForecast,
      signal,
      plans === undefined ? undefined : { plans },
    );
  }
  summary(employeeId: string, month: string, signal?: AbortSignal) {
    return this.request(
      `/api/attendance/employees/${employeeId}/forecast-summary?${new URLSearchParams({ month })}`,
      schema.flexForecastSummary,
      signal,
    );
  }
}
