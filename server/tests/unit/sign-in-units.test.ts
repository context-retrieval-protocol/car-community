import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config/config.js";
import { authenticate } from "../../src/lib/auth/authenticator.js";
import type { TokenVerifier, VerifiedToken } from "../../src/lib/auth/bearer-token-verifier.js";
import { hasRequiredClaims, identityFromClaims, scopesOf } from "../../src/lib/auth/identity.js";
import { OidcAuthenticator } from "../../src/lib/auth/oidc-authenticator.js";
import { SessionCookie } from "../../src/lib/auth/session-cookie.js";
import { Caller, type CallerIdentity, roleForScopes } from "../../src/lib/caller.js";
import { problemHandler } from "../../src/lib/http/problem-handler.js";
import { SignInService } from "../../src/services/sign-in/sign-in.service.js";
import { silentLog, signedIn } from "../support/fixtures.js";

describe("Identity from token claims", () => {
  it("keeps only the subject, name, email and group names (N10)", () => {
    const identity = identityFromClaims(
      { sub: "u1", name: "Ada Admin", email: "ada@example.test", groups: ["/org/car-administrators", "car-readers", "car-readers"], phone: "1" },
      "groups",
    );
    expect(identity).toEqual({ subject: "u1", name: "Ada Admin", email: "ada@example.test", groups: ["car-administrators", "car-readers"] });
  });

  it("reads groups from a nested claim and falls back to the username for a name", () => {
    const identity = identityFromClaims({ sub: "u2", preferred_username: "svc", realm_access: { roles: ["ops"] } }, "realm_access.roles");
    expect(identity).toEqual({ subject: "u2", name: "svc", groups: ["ops"] });
  });

  it("refuses a token without a subject", () => {
    expect(() => identityFromClaims({ name: "x" }, "groups")).toThrow();
  });

  it("reads scopes from a scope string or an scp list", () => {
    expect(scopesOf({ scope: "openid car.read  car.publish" })).toEqual(["openid", "car.read", "car.publish"]);
    expect(scopesOf({ scp: ["car.admin", 3] })).toEqual(["car.admin"]);
    expect(scopesOf({})).toEqual([]);
  });
});

describe("Claims a host requires", () => {
  it("hold when every value is the claim, or in the claim's list", () => {
    expect(hasRequiredClaims({ org: "o42", orgs: ["o1", "o42"] }, { org: "o42" })).toBe(true);
    expect(hasRequiredClaims({ org: "o42", orgs: ["o1", "o42"] }, { org: "o42", orgs: "o42" })).toBe(true);
    expect(hasRequiredClaims({ org: "o42" }, undefined)).toBe(true);
    expect(hasRequiredClaims({ org: "o42" }, {})).toBe(true);
  });

  it("fail for another value, a missing claim, or a value of another type", () => {
    expect(hasRequiredClaims({ org: "o43" }, { org: "o42" })).toBe(false);
    expect(hasRequiredClaims({}, { org: "o42" })).toBe(false);
    expect(hasRequiredClaims({ org: 42 }, { org: "42" })).toBe(false);
    expect(hasRequiredClaims({ org: ["o1"] }, { org: "o42" })).toBe(false);
    expect(hasRequiredClaims({ org: "o42" }, { org: "o42", role: "admin" })).toBe(false);
  });
});

describe("Token scopes cap the caller's role", () => {
  it("maps the registry's scopes to the highest role they carry", () => {
    expect(roleForScopes(["openid", "car.read", "car.review"])).toBe("reviewer");
    expect(roleForScopes(["openid", "profile"])).toBeUndefined();
  });

  it("never gives more than the token's scope, nor more than the caller holds", () => {
    const admin = signedIn("administrator", { namespaces: ["acme.example"] });
    expect(admin.limitedTo("reader").highestRole).toBe("reader");
    expect(admin.limitedTo("reader").publisherNamespaces).toEqual([]);
    expect(admin.limitedTo("publisher").publisherNamespaces).toEqual(["acme.example"]);
    expect(signedIn("reader").limitedTo("administrator").highestRole).toBe("reader");
    expect(admin.limitedTo(undefined).highestRole).toBeUndefined();
    expect(admin.limitedTo(undefined).isAnonymous).toBe(false);
  });
});

describe("Return address after sign-in", () => {
  it.each([
    ["/authorities/urn:car:acme.example:security?tab=1", "/authorities/urn:car:acme.example:security?tab=1"],
    [undefined, "/"],
    ["https://evil.example/", "/"],
    ["//evil.example/", "/"],
    ["/\\evil.example", "/"],
    ["/ok\u0000", "/"],
    ["access", "/"],
  ])("%s goes to %s", (given, expected) => {
    expect(SignInService.safeReturnTo(given)).toBe(expected);
  });
});

describe("Session cookie", () => {
  it("is __Host- prefixed and Secure over HTTPS, plain over local HTTP", () => {
    expect(new SessionCookie("https://registry.example").name).toBe("__Host-car_session");
    expect(new SessionCookie("http://localhost:8480").name).toBe("car_session");
  });

  it("reads its own value among other cookies", async () => {
    const cookie = new SessionCookie("http://localhost:8480");
    const app = express().get("/", (req, res) => {
      res.json({ token: cookie.read(req) ?? null });
    });
    expect((await request(app).get("/").set("Cookie", "a=1; car_session=tok%2B; b=2")).body.token).toBe("tok%2B");
    expect((await request(app).get("/").set("Cookie", "car_sessionx=1")).body.token).toBeNull();
    expect((await request(app).get("/")).body.token).toBeNull();
  });
});

describe("Sign-in configuration", () => {
  const base = { DATABASE_URL: "postgresql://x@localhost/db" };
  it("needs a client with an issuer, and an issuer with a client", () => {
    expect(() => loadConfig({ ...base, OIDC_ISSUER: "http://localhost:8180/realms/car" })).toThrow(/OIDC_CLIENT_ID/);
    expect(() => loadConfig({ ...base, OIDC_CLIENT_ID: "car-portal" })).toThrow(/OIDC_ISSUER/);
    expect(loadConfig({ ...base, OIDC_ISSUER: "http://localhost:8180/realms/car", OIDC_CLIENT_ID: "car-portal" }).OIDC_GROUPS_CLAIM).toBe("groups");
  });
});

/** The authenticator, with its token check, sessions and roles stood in. */
function authenticatorApp(options: { token?: VerifiedToken; session?: CallerIdentity }) {
  const cookie = new SessionCookie("https://registry.test");
  const tokens: TokenVerifier = {
    verify: async (token) => {
      if (token !== "good" || !options.token) throw new Error("bad token");
      return options.token;
    },
  };
  const authenticator = new OidcAuthenticator(
    {
      tokens,
      sessions: { identityForSession: async (t) => (t === "live" ? options.session : undefined) },
      roles: { callerFor: async (identity) => Caller.signedIn(identity, identity.groups.includes("admins") ? ["administrator"] : ["reader"]) },
      cookie,
    },
    ["https://registry.test"],
  );
  const app = express();
  app.use((req, _res, next) => {
    req.context = { requestId: "t", caller: Caller.anonymous(), log: silentLog };
    next();
  });
  app.use(authenticate(authenticator));
  app.all(/.*/, (req, res) => {
    res.json({ actor: req.context.caller.actor, role: req.context.caller.highestRole ?? null });
  });
  app.use(problemHandler({ resourceMetadataUrl: "https://registry.test/.well-known/oauth-protected-resource" }));
  return app;
}

describe("Authenticator", () => {
  const admin = { subject: "ada", groups: ["admins"] };

  it("signs in a bearer token with the role its scopes allow", async () => {
    const app = authenticatorApp({ token: { identity: admin, scopes: ["car.read"] } });
    const res = await request(app).get("/v1/x").set("Authorization", "Bearer good");
    expect(res.body).toEqual({ actor: "ada", role: "reader" });
  });

  it("refuses a token that is not valid, naming the error and the resource metadata", async () => {
    const res = await request(authenticatorApp({})).get("/v1/x").set("Authorization", "Bearer forged");
    expect(res.status).toBe(401);
    expect(res.body.type).toMatch(/invalid-token/);
    expect(res.headers["www-authenticate"]).toBe(
      'Bearer error="invalid_token", resource_metadata="https://registry.test/.well-known/oauth-protected-resource"',
    );
  });

  it("refuses an Authorization header that is not a bearer token", async () => {
    expect((await request(authenticatorApp({})).get("/v1/x").set("Authorization", "Basic YTpi")).status).toBe(401);
  });

  it("signs in a live portal session, and leaves an unknown one anonymous", async () => {
    const app = authenticatorApp({ session: admin });
    expect((await request(app).get("/v1/x").set("Cookie", "__Host-car_session=live")).body).toEqual({ actor: "ada", role: "administrator" });
    expect((await request(app).get("/v1/x").set("Cookie", "__Host-car_session=gone")).body).toEqual({ actor: "anonymous", role: null });
  });

  it("refuses a change made with the session cookie from another site", async () => {
    const app = authenticatorApp({ session: admin });
    const cookie = "__Host-car_session=live";
    expect((await request(app).post("/v1/x").set("Cookie", cookie).set("Origin", "https://evil.example")).status).toBe(403);
    expect((await request(app).post("/v1/x").set("Cookie", cookie)).status).toBe(403);
    expect((await request(app).post("/v1/x").set("Cookie", cookie).set("Origin", "https://registry.test")).status).toBe(200);
  });
});
