import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { AuthController, type PortalAbout } from "../../src/auth/auth.controller.js";
import { authRouter } from "../../src/auth/auth.router.js";
import { loadConfig } from "../../src/config/config.js";
import { authenticate } from "../../src/lib/auth/authenticator.js";
import type { TokenVerifier } from "../../src/lib/auth/bearer-token-verifier.js";
import { OidcAuthenticator } from "../../src/lib/auth/oidc-authenticator.js";
import { SessionCookie } from "../../src/lib/auth/session-cookie.js";
import { Caller, type CallerIdentity, type RoleGrant } from "../../src/lib/caller.js";
import { problemHandler } from "../../src/lib/http/problem-handler.js";
import type { OidcProvider } from "../../src/lib/auth/oidc-provider.js";
import type { LiveSessionRow, SessionRepository } from "../../src/repositories/session.repository.js";
import type { RoleAssignmentRepository, RoleAssignmentRow } from "../../src/repositories/role-assignment.repository.js";
import { AccessService } from "../../src/services/access/access.service.js";
import { SignInService } from "../../src/services/sign-in/sign-in.service.js";
import { silentLog } from "../support/fixtures.js";

const STARTED = new Date("2026-12-29T09:15:00.000Z");
const ENDS = new Date("2026-12-29T17:15:00.000Z");

const GRANTS: RoleGrant[] = [
  { role: "administrator", group: "car-administrators" },
  { role: "publisher", group: "acme-publishers", namespace: "acme.example" },
];

/** A person signed in through the portal: a session with its times, and the roles two groups give. */
const PERSON: CallerIdentity = {
  subject: "ada",
  name: "Ada Admin",
  email: "ada@example.test",
  groups: ["car-administrators", "acme-publishers"],
  session: { startedAt: STARTED, expiresAt: ENDS },
};

/**
 * /auth/session behind the OpenID Connect authenticator, with the token check, sessions and roles stood in: the
 * cookie "live" is PERSON's session, the bearer token "good" is the same person without a session.
 */
function sessionApp(about?: () => PortalAbout | Promise<PortalAbout>) {
  const cookie = new SessionCookie("https://registry.test");
  const tokens: TokenVerifier = {
    verify: async (token) => {
      if (token !== "good") throw new Error("bad token");
      const { session: _none, ...identity } = PERSON;
      return { identity, scopes: ["car.admin"] };
    },
  };
  const authenticator = new OidcAuthenticator(
    {
      tokens,
      sessions: { identityForSession: async (t) => (t === "live" ? PERSON : undefined) },
      roles: { callerFor: async (identity) => Caller.signedIn(identity, GRANTS.map((g) => g.role), ["acme.example"], GRANTS) },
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
  app.use(authRouter(new AuthController({} as SignInService, cookie, undefined, about)));
  app.use(problemHandler({}));
  return app;
}

const SIGNED_IN = "__Host-car_session=live";
const ABOUT = () => ({ organization: "Acme Corporation", provider: "Okta" });

describe("The portal's session answer", () => {
  it("tells a signed-in person the organization, the provider, the session's times and where each role comes from", async () => {
    const res = await request(sessionApp(ABOUT)).get("/auth/session").set("Cookie", SIGNED_IN);
    expect(res.body).toEqual({
      signInAvailable: true,
      signedIn: true,
      name: "Ada Admin",
      email: "ada@example.test",
      role: "administrator",
      namespaces: ["acme.example"],
      organization: "Acme Corporation",
      provider: "Okta",
      signedInAt: "2026-12-29T09:15:00.000Z",
      expiresAt: "2026-12-29T17:15:00.000Z",
      roleGrants: [
        { role: "administrator", group: "car-administrators" },
        { role: "publisher", group: "acme-publishers", namespace: "acme.example" },
      ],
    });
  });

  it("tells an anonymous visitor nothing about the organization, the provider or any session", async () => {
    const about = () => {
      throw new Error("asked about the organization for an anonymous visitor");
    };
    const signedOut = await request(sessionApp(about)).get("/auth/session");
    expect(signedOut.status).toBe(200);
    expect(signedOut.body).toEqual({ signInAvailable: true, signedIn: false });
    const expired = await request(sessionApp(ABOUT)).get("/auth/session").set("Cookie", "__Host-car_session=gone");
    expect(expired.body).toEqual({ signInAvailable: true, signedIn: false });
  });

  it("gives a bearer token no session times, but the organization and its grants", async () => {
    const res = await request(sessionApp(ABOUT)).get("/auth/session").set("Authorization", "Bearer good");
    expect(res.body).toMatchObject({ signedIn: true, organization: "Acme Corporation", roleGrants: GRANTS });
    expect(res.body).not.toHaveProperty("signedInAt");
    expect(res.body).not.toHaveProperty("expiresAt");
  });

  it("leaves out what the host does not name, and waits for a host that reads it live", async () => {
    const none = await request(sessionApp()).get("/auth/session").set("Cookie", SIGNED_IN);
    expect(none.body).not.toHaveProperty("organization");
    expect(none.body).not.toHaveProperty("provider");
    expect(none.body.roleGrants).toHaveLength(2);
    const onlyOrganization = await request(sessionApp(async () => ({ organization: "Acme Live" }))).get("/auth/session").set("Cookie", SIGNED_IN);
    expect(onlyOrganization.body.organization).toBe("Acme Live");
    expect(onlyOrganization.body).not.toHaveProperty("provider");
  });

  it("is never cached", async () => {
    const res = await request(sessionApp(ABOUT)).get("/auth/session").set("Cookie", SIGNED_IN);
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("A portal session's times", () => {
  it("come from the stored session: when it was created and when it expires", async () => {
    const row: LiveSessionRow = { subject: "ada", name: "Ada Admin", email: null, groups: ["g"], createdAt: STARTED, expiresAt: ENDS };
    const sessions = { findLive: async () => row } as unknown as SessionRepository;
    const service = new SignInService({} as OidcProvider, sessions, { publicUrl: "https://registry.test", scopes: "openid", groupsClaim: "groups", sessionTtlHours: 8 });
    expect(await service.identityForSession("tok")).toEqual({
      subject: "ada",
      name: "Ada Admin",
      groups: ["g"],
      session: { startedAt: STARTED, expiresAt: ENDS },
    });
  });
});

describe("Where a caller's roles come from", () => {
  it("names the group of every role assignment the person's groups hold", async () => {
    const rows: RoleAssignmentRow[] = [
      { id: "1", group: "car-administrators", role: "administrator", namespace: null },
      { id: "2", group: "acme-publishers", role: "publisher", namespace: "acme.example" },
    ];
    const assignments = { forGroups: async () => rows } as unknown as RoleAssignmentRepository;
    const access = new AccessService({ db: {} as never, audit: {} as never }, assignments, {} as never);
    const caller = await access.callerFor({ subject: "ada", groups: ["car-administrators", "acme-publishers"] });
    expect(caller.roleGrants).toEqual(GRANTS);
  });

  it("are kept by every caller a host derives", () => {
    const caller = Caller.signedIn(PERSON, ["administrator", "publisher"], ["acme.example"], GRANTS);
    const derived = {
      limitedTo: caller.limitedTo("reader"),
      within: caller.within({ namespaces: ["acme.example"], domains: [], authorities: [] }),
      alsoSeeing: caller.alsoSeeing(["urn:car:acme.example:x"]),
      notPublishingUnder: caller.notPublishingUnder(["other.example"]),
      onlyNamesUnder: caller.onlyNamesUnder("acme.example", ["urn:car:acme.example:x"]),
      declaring: caller.declaring({ providerId: "p", organizationId: "o" }),
    };
    for (const [name, d] of Object.entries(derived)) expect([name, d.roleGrants]).toEqual([name, GRANTS]);
  });

  it("are none for anonymous and system callers, and for a caller given none", () => {
    expect(Caller.anonymous().roleGrants).toEqual([]);
    expect(Caller.system("seed").roleGrants).toEqual([]);
    expect(Caller.signedIn({ subject: "s", groups: [] }, ["reader"]).roleGrants).toEqual([]);
  });
});

describe("Organization and provider names in the configuration", () => {
  const base = { DATABASE_URL: "postgresql://x@localhost/db" };
  it("are optional, and read when given", () => {
    const none = loadConfig(base);
    expect(none.ORGANIZATION_NAME).toBeUndefined();
    expect(none.OIDC_PROVIDER_NAME).toBeUndefined();
    const named = loadConfig({ ...base, ORGANIZATION_NAME: " Acme Corporation ", OIDC_PROVIDER_NAME: "Okta" });
    expect(named.ORGANIZATION_NAME).toBe("Acme Corporation");
    expect(named.OIDC_PROVIDER_NAME).toBe("Okta");
  });
});
