import { DeclaredCad } from "../../lib/cad/declared-cad.js";
import type { Contracts } from "../../lib/contracts.js";
import type { CheckResult } from "../../lib/errors.js";
import type { EndpointProbe } from "../../lib/net/endpoint-probe.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityRepository } from "../../repositories/authority.repository.js";
import { type DraftRepository, type DraftRow, namespaceOf } from "../../repositories/draft.repository.js";
import type { NamespaceRepository } from "../../repositories/namespace.repository.js";

type Check = CheckResult["check"];

export interface DraftCheckDependencies {
  contracts: Contracts;
  authorities: AuthorityRepository;
  drafts: DraftRepository;
  namespaces: NamespaceRepository;
  probe: EndpointProbe;
}

const fail = (check: Check, path: string, message: string): CheckResult => ({ check, passed: false, path, message });

/** A list of objects, or none when the draft does not have one yet. */
const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value.filter((v) => v && typeof v === "object") as T[]) : []);

/**
 * The six checks a draft must pass before it is submitted (F10 and decision 10). Each reports every failure with the
 * field it concerns, or one passing result. They read what the draft says, so an incomplete draft is checked as far as
 * it goes.
 */
export class DraftChecks {
  constructor(private readonly deps: DraftCheckDependencies) {}

  /**
   * Runs the six checks. When a reviewer runs them before approving (reviewing), the namespace check still needs a
   * proved namespace but not the reviewer's own right to publish under it: that right was the submitter's, checked
   * when the draft was submitted.
   */
  async run(ctx: RequestContext, draft: DraftRow, options: { reviewing?: boolean } = {}): Promise<CheckResult[]> {
    const cad = draft.cad;
    const endpoints = list<{ uri?: unknown; authoritySelector?: unknown }>(cad.mcpEndpoints);
    const groups = await Promise.all([
      this.schema(cad),
      this.identifier(draft),
      this.namespace(ctx, draft.authorityId, options.reviewing ?? false, cad),
      this.endpoints(endpoints),
      this.selectors(draft.authorityId, endpoints),
      this.overlap(draft.authorityId, list<{ id?: unknown }>(cad.domains)),
    ]);
    return groups.flat();
  }

  /** The specification's CAD schema and capability rules, and a statement of what the authority does not cover. */
  private async schema(cad: Record<string, unknown>): Promise<CheckResult[]> {
    const out = DeclaredCad.check(this.deps.contracts, cad).map((i) => fail("schema", `/cad${i.path}`, i.message));
    const scope = (cad.scope ?? {}) as { limitations?: unknown[]; exclusions?: unknown[] };
    if (!scope.limitations?.length && !scope.exclusions?.length) {
      out.push(fail("schema", "/cad/scope/limitations", "say what the authority does not cover"));
    }
    return out.length ? out : [{ check: "schema", passed: true }];
  }

  /** urn:car:<namespace>:<name> (decision 16), not taken by another authority or by another open draft. */
  private async identifier(draft: DraftRow): Promise<CheckResult[]> {
    const path = "/cad/authorityId";
    if (!this.deps.contracts.schemaValidator("AuthorityId")(draft.authorityId).ok) {
      return [fail("identifier", path, "must have the form urn:car:<namespace>:<name>")];
    }
    const registered = await this.deps.authorities.find(draft.authorityId);
    // A withdrawn authority's identifier is never used again, not even by a change to it (F15).
    if (registered?.registration === "withdrawn") return [fail("identifier", path, "belongs to a withdrawn authority and is not used again")];
    if (draft.baseVersion === null && registered) {
      return [fail("identifier", path, "is already registered: change that authority instead")];
    }
    if (await this.deps.drafts.findOpen(draft.authorityId, draft.id)) {
      return [fail("identifier", path, "is in another open draft")];
    }
    return [{ check: "identifier", passed: true }];
  }

  /** The namespace is registered, its control proved (F18), and the caller may publish under it (F24). */
  private async namespace(ctx: RequestContext, authorityId: string, reviewing: boolean, cad: Record<string, unknown>): Promise<CheckResult[]> {
    const name = namespaceOf(authorityId);
    const path = "/cad/authorityId";
    const row = name ? await this.deps.namespaces.find(name) : undefined;
    if (!row) return [fail("namespace", path, `the namespace ${name || "(none)"} is not registered`)];
    if (row.state !== "verified") return [fail("namespace", path, `control of ${name} is not proved yet`)];
    if (!reviewing && !ctx.caller.mayPublishUnder(name)) return [fail("namespace", path, `you may not publish under ${name}`)];
    if (!reviewing && !ctx.caller.mayPublish(authorityId)) return [fail("namespace", path, `you may not publish ${authorityId}`)];
    const declared = reviewing ? [] : ctx.caller.declarationProblems(cad);
    if (declared.length) return declared.map(([at, problem]) => fail("namespace", at, problem));
    return [{ check: "namespace", passed: true }];
  }

  /** Every endpoint answers, through the safe fetcher. */
  private async endpoints(endpoints: { uri?: unknown }[]): Promise<CheckResult[]> {
    if (!endpoints.length) return [fail("endpoint", "/cad/mcpEndpoints", "list at least one endpoint")];
    const results = await Promise.all(
      endpoints.map(async (endpoint, i) => {
        const path = `/cad/mcpEndpoints/${i}/uri`;
        if (typeof endpoint.uri !== "string") return fail("endpoint", path, "give the endpoint's address");
        const probe = await this.deps.probe.probe(endpoint.uri);
        return probe.answered ? undefined : fail("endpoint", path, probe.detail);
      }),
    );
    const failures = results.filter((r): r is CheckResult => r !== undefined);
    return failures.length ? failures : [{ check: "endpoint", passed: true }];
  }

  /** An endpoint another authority also lists is shared, and must say how to select this one (CAR 12.3). */
  private async selectors(authorityId: string, endpoints: { uri?: unknown; authoritySelector?: unknown }[]): Promise<CheckResult[]> {
    const uris = endpoints.map((e) => e.uri).filter((u): u is string => typeof u === "string");
    const shared = new Map<string, string>();
    for (const user of await this.deps.authorities.endpointUsers(uris, authorityId)) shared.set(user.uri, user.authorityId);
    const failures = endpoints.flatMap((endpoint, i) => {
      const other = typeof endpoint.uri === "string" ? shared.get(endpoint.uri) : undefined;
      return other && !endpoint.authoritySelector
        ? [fail("selector", `/cad/mcpEndpoints/${i}/authoritySelector`, `the endpoint is shared with ${other}: say how to select this authority`)]
        : [];
    });
    return failures.length ? failures : [{ check: "selector", passed: true }];
  }

  /** No other active authority in the namespace claims the same domain (decision 10). */
  private async overlap(authorityId: string, domains: { id?: unknown }[]): Promise<CheckResult[]> {
    const ids = domains.map((d) => d.id).filter((id): id is string => typeof id === "string");
    const holders = await this.deps.authorities.activeDomainHolders(namespaceOf(authorityId), ids, authorityId);
    const failures = domains.flatMap((domain, i) =>
      holders
        .filter((h) => h.domainId === domain.id)
        .map((h) => fail("overlap", `/cad/domains/${i}/id`, `${h.authorityId} already holds this domain in ${namespaceOf(authorityId)}`)),
    );
    return failures.length ? failures : [{ check: "overlap", passed: true }];
  }
}
