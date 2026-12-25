import { afterEach, describe, expect, it, vi } from "vitest";
import { basePath, registryBaseUrl } from "@/lib/base-path";
import { createRegistryClient } from "@/services/registry-client";
import { SessionService } from "@/services/session.service";

/** Puts a <base href> in the page, as the registry does when it serves the portal under a path. */
function servedUnder(href: string): void {
  const base = document.createElement("base");
  base.href = href;
  document.head.append(base);
}

afterEach(() => {
  document.head.querySelectorAll("base").forEach((b) => b.remove());
  vi.unstubAllGlobals();
});

describe("Where the portal is served", () => {
  it("is the root when the page has no <base href>, as under the development server", () => {
    expect(basePath()).toBe("");
    expect(registryBaseUrl()).toBe(window.location.origin);
  });

  it("is the path the registry names with <base href>", () => {
    servedUnder("/t/acme/");
    expect(basePath()).toBe("/t/acme");
    expect(registryBaseUrl()).toBe(`${window.location.origin}/t/acme`);
  });

  it("sends API calls and sign-in under that path", async () => {
    servedUnder("/t/acme/");
    const calls: string[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(input instanceof Request ? input.url : String(input));
      return new Response(JSON.stringify({ signInAvailable: true, signedIn: false }), { headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetch);
    await createRegistryClient({ fetch }).GET("/v1/registry");
    const session = new SessionService({ fetch });
    await session.current();
    expect(calls).toEqual([`${window.location.origin}/t/acme/v1/registry`, `${window.location.origin}/t/acme/auth/session`]);
    expect(session.signInHref("/authorities")).toBe(`${window.location.origin}/t/acme/auth/sign-in?returnTo=%2Fauthorities`);
  });
});
