import { readdirSync, readFileSync } from "node:fs";
import type { TxtResolver } from "../../src/lib/dns/txt-resolver.js";
import type { EndpointProbe, ProbeResult } from "../../src/lib/net/endpoint-probe.js";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Request } from "express";
import type { Response } from "supertest";
import { expect } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config/config.js";
import { createContainer, type Container } from "../../src/container.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import type { Authenticator } from "../../src/lib/auth/authenticator.js";
import { Caller, type Reach, type Role } from "../../src/lib/caller.js";
import { Contracts } from "../../src/lib/contracts.js";
import type { SeedAuthority, SeedDomain } from "../../src/services/seed/seed-import.service.js";
import type { Mailer, MailMessage } from "../../src/lib/mail/mailer.js";
import { silentLog } from "./fixtures.js";

/** Header a test sets to call as someone: JSON {role?, subject?, groups?, namespaces?}. Test builds only. */
export const AS = "x-test-caller";

export interface TestCaller {
  role?: Role;
  subject?: string;
  name?: string;
  groups?: string[];
  namespaces?: string[];
  /** Limits the caller as a host's API client is limited (Caller.within). */
  reach?: Partial<Reach>;
  /** Authorities the caller sees whatever its reach, role or their level (Caller.alsoSeeing). */
  alwaysSees?: string[];
  /** Calls as no one, with the other fields applied to the anonymous caller. */
  anonymous?: boolean;
  /** Namespaces the caller may never publish under, whatever its role (Caller.notPublishingUnder). */
  barred?: string[];
  /** Under each namespace, the only identifiers the caller may publish (Caller.onlyNamesUnder). */
  namedOnly?: Record<string, string[]>;
  /** Under each namespace, prefixes of further identifiers the caller may publish (the third argument of onlyNamesUnder). */
  prefixes?: Record<string, string[]>;
  /** The provider and organization every CAD the caller publishes must name (Caller.declaring). */
  declares?: { providerId: string; organizationId: string };
}

export function as(caller: TestCaller): string {
  return JSON.stringify(caller);
}

/** Signs in whoever the test header names; anonymous without it. Stands in for OpenID Connect in tests of rules. */
class HeaderAuthenticator implements Authenticator {
  async authenticate(req: Request): Promise<Caller> {
    const header = req.get(AS);
    if (!header) return Caller.anonymous();
    const c = JSON.parse(header) as TestCaller;
    const identity = { subject: c.subject ?? `test-${c.role ?? "member"}`, groups: c.groups ?? [], ...(c.name ? { name: c.name } : {}) };
    let caller = c.anonymous ? Caller.anonymous() : Caller.signedIn(identity, c.role ? [c.role] : [], c.namespaces ?? []);
    if (c.reach) caller = caller.within({ namespaces: [], domains: [], authorities: [], ...c.reach });
    if (c.barred) caller = caller.notPublishingUnder(c.barred);
    for (const [namespace, ids] of Object.entries(c.namedOnly ?? {})) caller = caller.onlyNamesUnder(namespace, ids, c.prefixes?.[namespace] ?? []);
    if (c.declares) caller = caller.declaring(c.declares);
    return c.alwaysSees ? caller.alsoSeeing(c.alwaysSees) : caller;
  }
}

/** DNS for tests: answers the TXT records set here, and never asks a real server. */
export class StubTxtResolver implements TxtResolver {
  readonly records = new Map<string, string[] | Error>();
  readonly asked: string[] = [];

  async txt(name: string): Promise<string[]> {
    this.asked.push(name);
    const answer = this.records.get(name) ?? [];
    if (answer instanceof Error) throw answer;
    return answer;
  }
}

/** Endpoints for tests: every address answers unless set otherwise here. */
export class StubEndpointProbe implements EndpointProbe {
  readonly silent = new Set<string>();
  readonly probed: string[] = [];

  async probe(uri: string): Promise<ProbeResult> {
    this.probed.push(uri);
    return this.silent.has(uri) ? { answered: false, detail: "No answer from this address." } : { answered: true, detail: "Answered with HTTP 405." };
  }
}

export function testContainer(
  db: PrismaClient,
  options: { inMemoryRateLimits?: boolean; env?: Record<string, string>; txtResolver?: TxtResolver; endpointProbe?: EndpointProbe; mailer?: Mailer; provisioning?: boolean } = {},
): Container {
  return createContainer(loadConfig({ ...process.env, PUBLIC_URL: "https://registry.test", ...options.env }), {
    db,
    authenticator: new HeaderAuthenticator(),
    inMemoryRateLimits: options.inMemoryRateLimits ?? true,
    // Tests never reach real DNS.
    txtResolver: options.txtResolver ?? new StubTxtResolver(),
    endpointProbe: options.endpointProbe ?? new StubEndpointProbe(),
    // Tests never send email.
    mailer: options.mailer ?? new RecordingMailer(),
    provisioning: options.provisioning,
  });
}

/** Email for tests: records each message, or fails when told to. */
export class RecordingMailer implements Mailer {
  readonly enabled = true;
  readonly sent: MailMessage[] = [];
  failing = false;

  async send(message: MailMessage): Promise<void> {
    if (this.failing) throw new Error("The mail server refused the message.");
    this.sent.push(message);
  }
}

export function testApp(container: Container) {
  return createApp(container);
}

/** Asserts a response's status and that its body matches the contract for that operation and status. */
export function expectContract(res: Response, operationId: string, status: number): void {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const check = Contracts.instance().responseValidator(operationId, status)(res.body);
  expect(check.ok ? [] : check.issues).toEqual([]);
}

/**
 * Just after the newest audit event, by the database's own clock: a test looks only at events after this, since the
 * audit log keeps every test's entries. The process's clock cannot be used: it is not the database's.
 */
export async function auditMark(db: PrismaClient): Promise<Date> {
  const newest = await db.auditEvent.findFirst({ orderBy: { at: "desc" }, select: { at: true } });
  return new Date((newest?.at.getTime() ?? 0) + 1);
}

/** Empties the registry's tables (the audit log stays: it cannot be emptied) and sets anonymous discovery and review (on unless given). */
export async function resetRegistry(db: PrismaClient, settings: { anonymousDiscovery: boolean; reviewRequired?: boolean }): Promise<void> {
  await db.$transaction([
    db.verification.deleteMany(),
    db.endpointCheck.deleteMany(),
    db.authorityVersion.deleteMany(),
    db.authority.deleteMany(),
    db.draft.deleteMany(),
    db.roleAssignment.deleteMany(),
    db.namespace.deleteMany(),
    db.domain.deleteMany(),
    db.rateLimit.deleteMany(),
    db.session.deleteMany(),
    db.signInRequest.deleteMany(),
    db.settings.update({
      where: { id: 1 },
      data: { reviewRequired: true, endpointChecks: true, auditRetentionYears: 7, allowedPrivateNetworks: [], ...settings },
    }),
  ]);
}

const EXAMPLES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "examples");

export function exampleAuthorities(): SeedAuthority[] {
  return readdirSync(join(EXAMPLES, "authorities"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(EXAMPLES, "authorities", f), "utf8")) as SeedAuthority);
}

export function exampleDomains(): SeedDomain[] {
  return JSON.parse(readFileSync(join(EXAMPLES, "domains.json"), "utf8")) as SeedDomain[];
}

export const seedContext = { requestId: "test-seed", caller: Caller.system("seed"), log: silentLog };

/** Imports the examples, as npm run seed:examples does. */
export async function seedExamples(container: Container): Promise<void> {
  await container.services.seed.importDomains(seedContext, exampleDomains());
  for (const entry of exampleAuthorities()) await container.services.seed.importAuthority(seedContext, entry);
}
