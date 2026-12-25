import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { withBase } from "../../src/app.js";
import { identityFromClaims } from "../../src/lib/auth/identity.js";
import type { AuthorizationRequest, OidcProvider } from "../../src/lib/auth/oidc-provider.js";
import { SessionCookie } from "../../src/lib/auth/session-cookie.js";
import { UnauthorizedError } from "../../src/lib/errors.js";
import { problemHandler } from "../../src/lib/http/problem-handler.js";
import { addressUnder } from "../../src/lib/public-address.js";
import type { SessionRepository, SessionRow, SignInRequestRow } from "../../src/repositories/session.repository.js";
import { SignInService } from "../../src/services/sign-in/sign-in.service.js";
import { smokeTarget } from "../../src/smoke/smoke-checks.js";

describe("Addresses under the public address's path", () => {
  it.each([
    ["https://host", "auth/callback", "https://host/auth/callback"],
    ["https://host/t/acme", "auth/callback", "https://host/t/acme/auth/callback"],
    ["https://host/t/acme/", "/auth/callback", "https://host/t/acme/auth/callback"],
    ["https://host/t/acme?x=1#y", "", "https://host/t/acme/"],
    ["https://host/t/acme", "authorities?q=a", "https://host/t/acme/authorities?q=a"],
  ])("%s + %s is %s", (base, path, expected) => {
    expect(addressUnder(base, path).href).toBe(expected);
  });
});

describe("Session cookie under a path", () => {
  it("is named after the path, so two registries on one host keep separate sessions", () => {
    expect(new SessionCookie("https://host/t/acme").name).toBe("__Host-car_session-t-acme");
    expect(new SessionCookie("https://host/t/acme/").name).toBe("__Host-car_session-t-acme");
    expect(new SessionCookie("http://localhost:8480/teams/a%20b").name).toBe("car_session-teams-a_b");
    expect(new SessionCookie("https://host/t/acme").name).not.toBe(new SessionCookie("https://host/t/globex").name);
    expect(new SessionCookie("https://host/").name).toBe("__Host-car_session");
  });
});

describe("Groups from several claims", () => {
  it("puts the names of every listed claim together, once each", () => {
    const identity = identityFromClaims({ sub: "u1", groups: ["/org/car-readers"], roles: ["Workspace admin", "car-readers"] }, "groups, roles");
    expect(identity.groups).toEqual(["car-readers", "Workspace admin"]);
    expect(identityFromClaims({ sub: "u1", roles: ["r"] }, "groups,roles").groups).toEqual(["r"]);
  });
});

/** A provider that records the sign-in it was asked to start and returns the claims given. */
class FakeProvider {
  started: AuthorizationRequest | undefined;
  constructor(private readonly claims: Record<string, unknown>) {}
  async authorizationUrl(req: AuthorizationRequest): Promise<URL> {
    this.started = req;
    return new URL("https://idp.test/authorize");
  }
  async finish(): Promise<Record<string, unknown>> {
    return this.claims;
  }
  async signOutUrl(postSignOutUri: string): Promise<URL> {
    return new URL(`https://idp.test/logout?to=${encodeURIComponent(postSignOutUri)}`);
  }
}

/** Sessions in memory. */
class MemorySessions {
  readonly sessions = new Map<string, SessionRow>();
  private readonly requests = new Map<string, SignInRequestRow>();
  async saveSignInRequest(state: string, row: SignInRequestRow): Promise<void> {
    this.requests.set(state, row);
  }
  async takeSignInRequest(state: string): Promise<SignInRequestRow | undefined> {
    const row = this.requests.get(state);
    this.requests.delete(state);
    return row;
  }
  async create(tokenHash: string, row: SessionRow): Promise<void> {
    this.sessions.set(tokenHash, row);
  }
  async delete(): Promise<void> {}
}

describe("Sign-in under a path", () => {
  const claims = { sub: "ada", sid: "idp-session-1", groups: ["admins"] };

  function service(onSessionStarted?: (s: { tokenHash: string; claims: Record<string, unknown> }) => Promise<void>) {
    const provider = new FakeProvider(claims);
    const sessions = new MemorySessions();
    const signIn = new SignInService(provider as unknown as OidcProvider, sessions as unknown as SessionRepository, {
      publicUrl: "https://host/t/acme",
      scopes: "openid",
      groupsClaim: "groups",
      sessionTtlHours: 1,
      ...(onSessionStarted ? { onSessionStarted } : {}),
    });
    return { provider, sessions, signIn };
  }

  it("asks the provider to come back under the path, and names pages and sign-out there", async () => {
    const { provider, signIn } = service();
    await signIn.start("/authorities");
    expect(provider.started?.redirectUri).toBe("https://host/t/acme/auth/callback");
    expect(signIn.pagePath("/authorities?q=1")).toBe("/t/acme/authorities?q=1");
    expect(signIn.pagePath("sign-in-failed")).toBe("/t/acme/sign-in-failed");
    expect((await signIn.end(undefined))?.searchParams.get("to")).toBe("https://host/t/acme/");
  });

  it("tells the host about a new session: the key it is kept under and the provider's claims", async () => {
    const seen: { tokenHash: string; claims: Record<string, unknown> }[] = [];
    const { provider, sessions, signIn } = service(async (s) => {
      seen.push(s);
    });
    await signIn.start("/");
    const done = await signIn.finish(`?state=${provider.started!.state}&code=c`);
    expect(done?.returnTo).toBe("/");
    expect(seen).toHaveLength(1);
    expect([...sessions.sessions.keys()]).toEqual([seen[0]!.tokenHash]);
    expect(seen[0]!.claims).toEqual(claims);
  });
});

describe("The portal's shell under a path", () => {
  const shell = '<!doctype html><html><head><script type="module" src="./assets/a.js"></script></head><body></body></html>';

  it("names the path with a <base href>, and / at the root", () => {
    expect(withBase(shell, "/t/acme")).toContain('<head>\n    <base href="/t/acme/" />');
    expect(withBase(shell, "")).toContain('<base href="/" />');
    expect(withBase(shell, '/t/a"b')).toContain('<base href="/t/a%22b/" />');
  });
});

describe("Resource metadata per request", () => {
  it("points a 401 at the metadata the host names for that request", async () => {
    const app = express()
      .get("/t/:tenant/v1/x", () => {
        throw new UnauthorizedError("Sign in.", "invalid-token");
      })
      .use(problemHandler({ resourceMetadataUrl: (req) => `https://host${req.path.replace(/\/v1\/x$/, "")}/.well-known/oauth-protected-resource` }));
    const res = await request(app).get("/t/acme/v1/x");
    expect(res.status).toBe(401);
    expect(res.headers["www-authenticate"]).toContain('resource_metadata="https://host/t/acme/.well-known/oauth-protected-resource"');
  });
});

describe("The smoke command's addresses", () => {
  it("finds MCP under the registry's address, path kept, unless one is given", () => {
    expect(smokeTarget("https://example.org/registry/").mcpUrl.href).toBe("https://example.org/registry/mcp");
    expect(smokeTarget("https://example.org").mcpUrl.href).toBe("https://example.org/mcp");
    expect(smokeTarget("https://example.org/registry", { mcp: "https://mcp.example.org/" }).mcpUrl.href).toBe("https://mcp.example.org/");
    expect(() => smokeTarget("ftp://example.org")).toThrow(/not an http/);
  });
});
