import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Express } from "express";
import { createApp } from "../../src/app.js";
import { createSignIn } from "../../src/auth/sign-in.js";
import { loadConfig } from "../../src/config/config.js";
import { createContainer, type Container } from "../../src/container.js";
import { testDb } from "../support/database.js";
import { resetRegistry, seedExamples } from "../support/test-app.js";

/**
 * Sign-in against a real OpenID Connect provider: the Keycloak of docker/docker-compose.yml, with the realm in
 * docker/keycloak/car-realm.json (TEST_OIDC_ISSUER points elsewhere). People sign in through its login page; the
 * example agent gets tokens with client credentials.
 */
const ISSUER = process.env.TEST_OIDC_ISSUER ?? "http://localhost:8180/realms/car";
const PUBLIC_URL = "http://localhost:8480";
const PASSWORD = "car-local";

const db = testDb();

function signInContainer(env: Record<string, string> = {}): Container {
  return createContainer(
    loadConfig({ ...process.env, PUBLIC_URL, OIDC_ISSUER: ISSUER, OIDC_CLIENT_ID: "car-portal", ...env }),
    { db, inMemoryRateLimits: true },
  );
}

const container = signInContainer();
const app = createApp(container);

afterAll(() => container.close());

beforeAll(async () => {
  const res = await fetch(`${ISSUER}/.well-known/openid-configuration`).catch(() => undefined);
  if (res?.status !== 200) throw new Error(`Keycloak is not running at ${ISSUER}: docker compose -f docker/docker-compose.yml up -d keycloak`);
});

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: false });
  await seedExamples(container);
  await db.roleAssignment.createMany({
    data: [
      { group: "car-readers", role: "reader" },
      { group: "car-publishers", role: "publisher", namespace: "acme.example" },
      { group: "car-reviewers", role: "reviewer" },
      { group: "car-administrators", role: "administrator" },
    ],
  });
});

/** Cookies a browser would keep for the provider, by name. */
class CookieJar {
  private readonly cookies = new Map<string, string>();
  keep(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const at = pair?.indexOf("=") ?? -1;
      if (pair && at > 0) this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
  }
  get header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

/** Signs in as a realm user through the provider's own login page; returns the provider's callback query. */
async function throughProvider(username: string, returnTo = "/", through: Express = app): Promise<string> {
  const start = await request(through).get(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  expect(start.status).toBe(302);
  const jar = new CookieJar();
  const page = await fetch(start.headers.location as string, { redirect: "manual" });
  jar.keep(page);
  const html = await page.text();
  const action = /<form[^>]*id="kc-form-login"[^>]*action="([^"]+)"/.exec(html)?.[1];
  if (!action) throw new Error("No login form on the provider's page");
  const login = await fetch(action.replaceAll("&amp;", "&"), {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: jar.header },
    body: new URLSearchParams({ username, password: PASSWORD, credentialId: "" }),
  });
  const back = new URL(login.headers.get("location") ?? "");
  expect(`${back.origin}${back.pathname}`).toBe(`${PUBLIC_URL}/auth/callback`);
  return back.search;
}

/** Signs in as a realm user and returns the registry's session cookie. */
async function signIn(username: string): Promise<string> {
  const done = await request(app).get(`/auth/callback${await throughProvider(username)}`);
  expect(done.status).toBe(302);
  const cookie = (done.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith("car_session="));
  if (!cookie) throw new Error("No session cookie");
  return cookie.split(";")[0] as string;
}

async function agentToken(scope: string): Promise<string> {
  const res = await fetch(`${ISSUER}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: "car-agent", client_secret: "car-agent-local-secret", scope }),
  });
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new Error(`No token: ${JSON.stringify(body)}`);
  return body.access_token;
}

/** A registry whose host requires these claim values of every sign-in and token (createSignIn's requiredClaims). */
function requiring(requiredClaims: Record<string, string>): { container: Container; app: Express } {
  const container = signInContainer();
  const parts = createSignIn(
    { publicUrl: PUBLIC_URL, issuer: ISSUER, clientId: "car-portal", scopes: "openid profile email", groupsClaim: "groups", sessionTtlHours: 8, requiredClaims },
    db,
    container.services.access,
  );
  container.authenticator = parts.authenticator;
  container.authRouter = parts.router;
  return { container, app: createApp(container) };
}

describe("Claims a host requires of every sign-in and token", () => {
  it("start a session only for a person who carries them", async () => {
    const other = requiring({ email: "someone-else@example.test" });
    const own = requiring({ email: "admin@example.test" });
    try {
      const refused = await request(other.app).get(`/auth/callback${await throughProvider("admin", "/", other.app)}`);
      expect(refused.status).toBe(302);
      expect(refused.headers.location).toBe("/sign-in-failed");
      expect(((refused.headers["set-cookie"] as unknown as string[] | undefined) ?? []).join("\n")).not.toContain("car_session=");
      expect(await db.session.count()).toBe(0);

      const taken = await request(own.app).get(`/auth/callback${await throughProvider("admin", "/", own.app)}`);
      expect((taken.headers["set-cookie"] as unknown as string[]).join("\n")).toContain("car_session=");
      expect(await db.session.count()).toBe(1);
    } finally {
      await Promise.all([other.container.close(), own.container.close()]);
    }
  });

  it("refuse an agent's token without them, and take one with them", async () => {
    const other = requiring({ azp: "another-client" });
    const own = requiring({ azp: "car-agent" });
    try {
      const token = await agentToken("car.read");
      const refused = await request(other.app).get("/v1/authorities").set("Authorization", `Bearer ${token}`);
      expect(refused.status).toBe(401);
      expect(refused.body.code).toBe("invalid-token");
      expect((await request(own.app).get("/v1/authorities").set("Authorization", `Bearer ${token}`)).status).toBe(200);
    } finally {
      await Promise.all([other.container.close(), own.container.close()]);
    }
  });
});

describe("Portal sign-in with OpenID Connect (F23, N5)", () => {
  it("signs a person in through the provider and returns them to the page they were on", async () => {
    const query = await throughProvider("admin", "/access");
    const done = await request(app).get(`/auth/callback${query}`);
    expect(done.status).toBe(302);
    expect(done.headers.location).toBe("/access");
    const setCookie = (done.headers["set-cookie"] as unknown as string[]).join("\n");
    expect(setCookie).toMatch(/car_session=[^;]+; Max-Age=28800; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Lax/);

    const cookie = setCookie.split(";")[0] as string;
    const session = await request(app).get("/auth/session").set("Cookie", cookie);
    expect(session.body).toEqual({
      signInAvailable: true,
      signedIn: true,
      name: "Ada Admin",
      email: "admin@example.test",
      role: "administrator",
      namespaces: [],
      signedInAt: expect.any(String),
      expiresAt: expect.any(String),
      roleGrants: [{ role: "administrator", group: "car-administrators" }],
    });
  });

  it("tells a signed-in person the organization, the provider, the session's times and the group of each role", async () => {
    const named = signInContainer({ ORGANIZATION_NAME: "Acme Corporation", OIDC_PROVIDER_NAME: "Keycloak" });
    const namedApp = createApp(named);
    try {
      const before = Date.now();
      const done = await request(namedApp).get(`/auth/callback${await throughProvider("publisher", "/", namedApp)}`);
      const cookie = (done.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith("car_session="))?.split(";")[0] as string;
      const session = await request(namedApp).get("/auth/session").set("Cookie", cookie);
      expect(session.body).toMatchObject({
        signedIn: true,
        name: "Paul Publisher",
        role: "publisher",
        organization: "Acme Corporation",
        provider: "Keycloak",
        roleGrants: [{ role: "publisher", group: "car-publishers", namespace: "acme.example" }],
      });
      const row = await db.session.findFirstOrThrow();
      expect(session.body.signedInAt).toBe(row.createdAt.toISOString());
      expect(session.body.expiresAt).toBe(row.expiresAt.toISOString());
      expect(Date.parse(session.body.signedInAt)).toBeGreaterThanOrEqual(before - 1000);
      expect(Date.parse(session.body.expiresAt) - Date.parse(session.body.signedInAt)).toBeGreaterThan(8 * 3600_000 - 5000);

      expect((await request(namedApp).get("/auth/session")).body).toEqual({ signInAvailable: true, signedIn: false });
      const token = await agentToken("car.publish");
      const agent = await request(namedApp).get("/auth/session").set("Authorization", `Bearer ${token}`);
      expect(agent.body).toMatchObject({ signedIn: true, organization: "Acme Corporation", roleGrants: [{ role: "publisher", group: "car-publishers", namespace: "acme.example" }] });
      expect(agent.body).not.toHaveProperty("signedInAt");
      expect(agent.body).not.toHaveProperty("expiresAt");
    } finally {
      await named.close();
    }
  });

  it("keeps only a hash of the session token, with name, email and groups (N10)", async () => {
    const cookie = await signIn("publisher");
    const token = cookie.split("=")[1] as string;
    const rows = await db.session.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]?.tokenHash).not.toContain(token);
    expect(rows[0]).toMatchObject({ name: "Paul Publisher", email: "publisher@example.test", groups: ["car-publishers"] });
    expect(await db.signInRequest.count()).toBe(0);
  });

  it("gives each person the role of their group, and refuses what is above it", async () => {
    const reader = await signIn("reader");
    const admin = await signIn("admin");
    expect((await request(app).get("/auth/session").set("Cookie", reader)).body.role).toBe("reader");
    expect((await request(app).get("/v1/authorities").set("Cookie", reader)).status).toBe(200);
    expect((await request(app).get("/v1/role-assignments").set("Cookie", reader)).status).toBe(403);
    expect((await request(app).get("/v1/role-assignments").set("Cookie", admin)).status).toBe(200);
    expect((await request(app).get("/v1/role-assignments")).status).toBe(401);
  });

  it("names the publisher's namespaces", async () => {
    const session = await request(app).get("/auth/session").set("Cookie", await signIn("publisher"));
    expect(session.body).toMatchObject({ role: "publisher", namespaces: ["acme.example"] });
  });

  it("accepts changes made with the session only from the registry's own pages", async () => {
    const admin = await signIn("admin");
    const change = () => request(app).post("/v1/role-assignments").set("Cookie", admin).send({ group: "acme-staff", role: "reader" });
    expect((await change()).status).toBe(403);
    expect((await change().set("Origin", "https://evil.example")).status).toBe(403);
    expect((await change().set("Origin", PUBLIC_URL)).status).toBe(201);
  });

  it("uses each sign-in once: a replayed or unknown callback fails", async () => {
    const query = await throughProvider("reader");
    expect((await request(app).get(`/auth/callback${query}`)).headers.location).toBe("/");
    const replay = await request(app).get(`/auth/callback${query}`);
    expect(replay.headers.location).toBe("/sign-in-failed");
    expect(replay.headers["set-cookie"]).toBeUndefined();
    expect((await request(app).get("/auth/callback?state=made-up&code=x")).headers.location).toBe("/sign-in-failed");
  });

  it("signs out: the session ends and the provider's sign-out address is returned", async () => {
    const reader = await signIn("reader");
    const out = await request(app).post("/auth/sign-out").set("Cookie", reader).set("Origin", PUBLIC_URL);
    expect(out.status).toBe(200);
    expect(out.body.signOutUrl).toMatch(new RegExp(`^${ISSUER}/protocol/openid-connect/logout\\?`));
    expect(await db.session.count()).toBe(0);
    expect((await request(app).get("/auth/session").set("Cookie", reader)).body.signedIn).toBe(false);
  });

  it("sends nobody to another site after sign-in", async () => {
    const start = await request(app).get(`/auth/sign-in?returnTo=${encodeURIComponent("https://evil.example/")}`);
    const state = new URL(start.headers.location as string).searchParams.get("state");
    expect((await db.signInRequest.findUnique({ where: { state: state ?? "" } }))?.returnTo).toBe("/");
  });
});

describe("Agents with bearer tokens (N5)", () => {
  it("signs an agent in with the role its group holds, within the token's scope", async () => {
    // The example agent is in car-publishers. Give that group the administrator role for this test.
    await db.roleAssignment.create({ data: { group: "car-publishers", role: "administrator" } });
    const read = await agentToken("car.read");
    const adminScope = await agentToken("car.admin");
    expect((await request(app).get("/v1/authorities").set("Authorization", `Bearer ${read}`)).status).toBe(200);
    expect((await request(app).get("/v1/role-assignments").set("Authorization", `Bearer ${read}`)).status).toBe(403);
    expect((await request(app).get("/v1/role-assignments").set("Authorization", `Bearer ${adminScope}`)).status).toBe(200);
  });

  it("gives a token no more than its group's role, whatever its scope", async () => {
    const token = await agentToken("car.admin");
    expect((await request(app).get("/v1/role-assignments").set("Authorization", `Bearer ${token}`)).status).toBe(403);
  });

  it("refuses a token that is altered, and points MCP clients to the resource metadata", async () => {
    const token = await agentToken("car.read");
    const [header, payload, signature] = token.split(".") as [string, string, string];
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    const forged = `${header}.${Buffer.from(JSON.stringify({ ...claims, groups: ["car-administrators"] })).toString("base64url")}.${signature}`;
    for (const path of ["/v1/authorities", "/mcp"]) {
      const res = await request(app).post(path).set("Authorization", `Bearer ${forged}`).send({});
      expect(res.status).toBe(401);
      expect(res.headers["www-authenticate"]).toBe(
        `Bearer error="invalid_token", resource_metadata="${PUBLIC_URL}/.well-known/oauth-protected-resource"`,
      );
    }
  });

  it("refuses a token issued for another audience", async () => {
    const other = signInContainer({ OIDC_AUDIENCE: "https://another-registry.example" });
    const res = await request(createApp(other)).get("/v1/authorities").set("Authorization", `Bearer ${await agentToken("car.read")}`);
    expect(res.status).toBe(401);
  });

  it("describes this registry as a protected resource (RFC 9728)", async () => {
    const res = await request(app).get("/.well-known/oauth-protected-resource");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      resource: PUBLIC_URL,
      authorization_servers: [ISSUER],
      scopes_supported: ["car.read", "car.publish", "car.review", "car.admin"],
      bearer_methods_supported: ["header"],
    });
  });
});
