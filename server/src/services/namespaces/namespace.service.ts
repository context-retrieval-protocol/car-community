import type { Namespace, NamespaceInput, NamespacePage, PageRequest } from "../../lib/contract-types.js";
import { Cursor, toPage } from "../../lib/cursor.js";
import type { TxtResolver } from "../../lib/dns/txt-resolver.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { NamespaceCheckResult, NamespaceRepository, NamespaceRow, NamespaceState } from "../../repositories/namespace.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import { NamespaceChallenge } from "./namespace-challenge.js";

/**
 * A DNS name with at least two labels, lower case: the namespace part of urn:car:<namespace>:<name>. A single label
 * (com, internal) could never be proved by one organization.
 */
const NAMESPACE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Namespaces (F18, F24): the DNS names publishers register authorities under. An administrator adds one and gets the
 * TXT record that proves control; checking finds the record through DNS. Reviewers and administrators see every
 * namespace; a publisher sees the ones it may publish under.
 */
/** Who hears that a verified namespace failed its recheck. */
export interface NamespaceAlerts {
  namespaceFailed(ctx: RequestContext, namespace: string, result: string): Promise<void>;
}

export class NamespaceService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly namespaces: NamespaceRepository,
    private readonly dns: TxtResolver,
    private readonly alerts?: NamespaceAlerts,
  ) {
    super(deps);
  }

  async list(ctx: RequestContext, page: PageRequest): Promise<NamespacePage> {
    const only = ctx.caller.hasRole("reviewer") ? undefined : ctx.caller.publisherNamespaces;
    const queryKey = Cursor.queryKey({ namespaces: only ?? "all" });
    const after = page.cursor ? String(Cursor.decode(page.cursor, queryKey)[0]) : undefined;
    const [rows, total] = await Promise.all([this.namespaces.list(only, page.limit, after), this.namespaces.count(only)]);
    return toPage(rows, page.limit, { queryKey, keyOf: (n) => [n.name], map: NamespaceService.entry, total });
  }

  async add(ctx: RequestContext, input: NamespaceInput): Promise<Namespace> {
    const name = input.name.trim().toLowerCase().replace(/\.$/, "");
    if (!NAMESPACE.test(name)) {
      throw new BadRequestError("A namespace is a domain name with at least two parts, such as acme.example.", [
        { check: "schema", passed: false, path: "/body/name", message: "must be a domain name with at least two parts" },
      ], "invalid-namespace");
    }
    return this.change(ctx, async (tx) => {
      const namespaces = this.namespaces.in(tx);
      if (await namespaces.exists(name)) throw new ConflictError(`The namespace ${name} is already registered.`, "namespace-exists");
      await namespaces.addPending(name, NamespaceChallenge.for(name));
      const row = (await namespaces.find(name)) as NamespaceRow;
      return { result: NamespaceService.entry(row), audit: { action: "namespace.added", subject: name } };
    });
  }

  /**
   * Looks for the TXT record now. Found: the namespace is verified (from the first time it was). Not found: a verified
   * namespace has failed, a pending one stays pending. A lookup that failed changes no state.
   */
  async check(ctx: RequestContext, name: string): Promise<Namespace> {
    const current = await this.namespaces.find(name);
    if (!current) throw new NotFoundError("No namespace has this name.");
    const result = await this.lookup(current);
    const at = new Date();
    const state: NamespaceState =
      result === "found" ? "verified" : result === "lookup_failed" ? current.state : current.state === "verified" ? "failed" : current.state;
    const verifiedAt = result === "found" ? (current.state === "verified" && current.verifiedAt ? current.verifiedAt : at) : current.verifiedAt;
    return this.change(ctx, async (tx) => {
      const namespaces = this.namespaces.in(tx);
      await namespaces.recordCheck(name, { state, result, verifiedAt, at });
      const row = (await namespaces.find(name)) as NamespaceRow;
      return { result: NamespaceService.entry(row), audit: { action: "namespace.checked", subject: name, detail: { result, state } } };
    });
  }

  /**
   * The daily recheck (F18): every verified namespace is checked again, and administrators are alerted for each one
   * whose record is gone, which stops publishing under it. A lookup that failed changes nothing and alerts no one.
   */
  async recheckVerified(ctx: RequestContext): Promise<{ checked: number; failed: string[] }> {
    const names = await this.namespaces.verifiedNames();
    const failed: string[] = [];
    for (const name of names) {
      const entry = await this.check(ctx, name);
      if (entry.state !== "failed") continue;
      failed.push(name);
      await this.alerts?.namespaceFailed(ctx, name, entry.lastCheckResult ?? "missing");
    }
    return { checked: names.length, failed };
  }

  private async lookup(row: NamespaceRow): Promise<NamespaceCheckResult> {
    let records: string[];
    try {
      records = await this.dns.txt(row.challengeName);
    } catch {
      return "lookup_failed";
    }
    if (records.includes(row.challengeValue)) return "found";
    return records.length ? "mismatch" : "missing";
  }

  static entry(row: NamespaceRow): Namespace {
    const entry: Namespace = { name: row.name, state: row.state, publisherGroups: row.publisherGroups, authorityCount: row.authorityCount };
    // The record stays visible until the namespace is verified, so it can be added or corrected.
    if (row.state !== "verified") entry.record = { type: "TXT", name: row.challengeName, value: row.challengeValue };
    if (row.verifiedAt) entry.verifiedAt = row.verifiedAt.toISOString();
    if (row.lastCheckedAt) entry.lastCheckedAt = row.lastCheckedAt.toISOString();
    if (row.lastCheckResult) entry.lastCheckResult = row.lastCheckResult === "lookup_failed" ? "lookup-failed" : row.lastCheckResult;
    return entry;
  }
}
