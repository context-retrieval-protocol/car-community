import { parseCrontab } from "graphile-worker";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config/config.js";
import { createContainer } from "../../src/container.js";
import { AnonymousAuthenticator } from "../../src/lib/auth/authenticator.js";
import { OidcAuthenticator } from "../../src/lib/auth/oidc-authenticator.js";

describe("Container", () => {
  const container = createContainer(loadConfig({ DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none" }), { inMemoryRateLimits: true });

  it("registers jobs whose schedule graphile-worker accepts", () => {
    expect(() => parseCrontab(container.jobs.crontab())).not.toThrow();
    expect(container.jobs.names()).toContain("rate-limits:prune");
  });

  it("mounts every discovery, role, namespace, draft, review, registration, status, verification and endpoint-check operation", () => {
    expect(container.v1Routers.flatMap((r) => r.operations).sort()).toEqual([
      "addNamespace",
      "approveDraft",
      "assignRole",
      "checkDraft",
      "checkEndpoints",
      "checkNamespace",
      "createDraft",
      "deleteDraft",
      "getAuthority",
      "getDraft",
      "getEndpoints",
      "getRegistryInfo",
      "getVersionChanges",
      "listAuthorities",
      "listDomains",
      "listDrafts",
      "listNamespaces",
      "listRoles",
      "listVersions",
      "recordVerification",
      "removeRole",
      "returnDraft",
      "revokeVerification",
      "saveDraft",
      "setStatus",
      "submitDraft",
      "submitRegistration",
    ]);
  });

  it("leaves every caller anonymous without an identity provider", () => {
    expect(container.authenticator).toBeInstanceOf(AnonymousAuthenticator);
    expect(container.services.signIn).toBeUndefined();
    expect(container.resourceMetadataUrl).toBeUndefined();
    expect(container.jobs.names()).not.toContain("sessions:prune");
  });

  it("signs people and agents in when an identity provider is configured", () => {
    const withSignIn = createContainer(
      loadConfig({
        DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none",
        PUBLIC_URL: "https://registry.example",
        OIDC_ISSUER: "https://idp.example/realms/car",
        OIDC_CLIENT_ID: "car-portal",
      }),
      { inMemoryRateLimits: true },
    );
    expect(withSignIn.authenticator).toBeInstanceOf(OidcAuthenticator);
    expect(withSignIn.services.signIn).toBeDefined();
    expect(withSignIn.resourceMetadataUrl).toBe("https://registry.example/.well-known/oauth-protected-resource");
    expect(withSignIn.jobs.names()).toContain("sessions:prune");
  });
});
