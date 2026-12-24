/** A stand-in for the registry's REST API and sign-in: answers by method and path, and records every request the portal made. */

import type { Role } from "@/lib/roles";
import { authorityPage, registryInfo } from "./fixtures";

export interface Answer {
  status?: number;
  body?: unknown;
  /** Response headers, such as an ETag. */
  headers?: Record<string, string>;
}

export interface RecordedCall {
  method: string;
  url: URL;
  body: unknown;
  /** Request headers, lower-cased. */
  headers?: Record<string, string>;
}

type Handler = (url: URL, body: unknown) => Answer | undefined;

export class FakeRegistry {
  readonly requests: URL[] = [];
  readonly calls: RecordedCall[] = [];
  private readonly handlers: { method: string; pattern: RegExp; handler: Handler }[] = [];

  /** Starts as a registry without an identity provider: everyone reads anonymously. */
  constructor() {
    this.on(/^\/auth\/session$/, { body: { signInAvailable: false, signedIn: false } });
    this.on(/^\/v1\/registry$/, { body: registryInfo() });
  }

  /** Answers GETs whose path matches; a later answer for the same path wins. */
  on(pattern: RegExp, answer: Answer | Handler): this {
    return this.onMethod("GET", pattern, answer);
  }

  onMethod(method: string, pattern: RegExp, answer: Answer | Handler): this {
    this.handlers.unshift({ method, pattern, handler: typeof answer === "function" ? answer : () => answer });
    return this;
  }

  /** The person the portal sees as signed in; with no role, an anonymous visitor of a registry with sign-in. */
  signedInAs(role: Role | undefined, person: { name?: string; namespaces?: string[] } = {}): this {
    const body = role
      ? { signInAvailable: true, signedIn: true, name: person.name ?? "Priya Raman", role, namespaces: person.namespaces ?? [] }
      : { signInAvailable: true, signedIn: false };
    return this.on(/^\/auth\/session$/, { body });
  }

  requestsTo(pattern: RegExp): URL[] {
    return this.requests.filter((url) => pattern.test(url.pathname));
  }

  callsTo(method: string, pattern: RegExp): RecordedCall[] {
    return this.calls.filter((call) => call.method === method && pattern.test(call.url.pathname));
  }

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request ? request.url : String(input));
    const method = (request?.method ?? init?.method ?? "GET").toUpperCase();
    const text = request ? await request.text() : typeof init?.body === "string" ? init.body : "";
    const body = text ? (JSON.parse(text) as unknown) : undefined;
    this.requests.push(url);
    const headers = Object.fromEntries(new Headers(request?.headers ?? init?.headers).entries());
    this.calls.push({ method, url, body, headers });
    for (const handler of this.handlers) {
      if (handler.method !== method || !handler.pattern.test(url.pathname)) continue;
      const answer = handler.handler(url, body);
      if (!answer) continue;
      const status = answer.status ?? 200;
      if (status === 204) return new Response(null, { status });
      const type = status >= 400 ? "application/problem+json" : "application/json";
      return new Response(JSON.stringify(answer.body ?? {}), { status, headers: { "content-type": type, ...answer.headers } });
    }
    return new Response(JSON.stringify({ type: "about:blank", title: "Not found", status: 404 }), { status: 404, headers: { "content-type": "application/problem+json" } });
  };
}

export const page = <T>(items: T[], extra: { nextCursor?: string; completeness?: "complete" | "partial"; total?: number } = {}) => ({
  body: { items, completeness: extra.completeness ?? "complete", total: extra.total ?? items.length, ...(extra.nextCursor ? { nextCursor: extra.nextCursor } : {}) },
});

/** listAuthorities' answer: the specification's discovery response, with the total. */
export const authorities = (results: Parameters<typeof authorityPage>[0], extra: Parameters<typeof authorityPage>[1] = {}) => ({ body: authorityPage(results, extra) });
