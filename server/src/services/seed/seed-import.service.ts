import { DeclaredCad } from "../../lib/cad/declared-cad.js";
import { VisibilitySetting } from "../../lib/visibility-setting.js";
import type { Cad, Status, Visibility } from "../../lib/contract-types.js";
import type { Contracts } from "../../lib/contracts.js";
import { ChecksFailedError, type CheckResult } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityRepository, AuthorityWriter, StatusChange } from "../../repositories/authority.repository.js";
import { namespaceOf } from "../../repositories/draft.repository.js";
import type { DomainRepository } from "../../repositories/domain.repository.js";
import type { NamespaceRepository } from "../../repositories/namespace.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import type { Publication, PublicationInput } from "../authorities/publication.js";
import { NamespaceChallenge } from "../namespaces/namespace-challenge.js";

/** N8: the largest CAD the registry accepts. */
export const MAX_CAD_BYTES = 256 * 1024;

/** A CAD as its publisher declares it: without the fields only the registry writes. */
export type DeclaredCadInput = Omit<Cad, "version" | "status" | "verification" | "createdAt" | "updatedAt">;

/** One authority to import: its CAD as the publisher declared it, and the registry's own settings for it. */
export interface SeedAuthority {
  cad: DeclaredCadInput;
  status?: Pick<Status, "registration" | "operation" | "statusDescription" | "replacedBy">;
  visibility?: Visibility;
}

export interface SeedDomain {
  id: string;
  name: string;
  description: string;
}

export type SeedOutcome = "created" | "updated" | "unchanged";

export interface SeedRepositories {
  authorities: AuthorityRepository;
  writer: AuthorityWriter;
  domains: DomainRepository;
  namespaces: NamespaceRepository;
  publication: Publication;
}

/**
 * Imports example or initial authorities directly, without drafts or review: an operator's tool for a new registry
 * and for tests. Every CAD is checked against the contract first. Running it again publishes a new version only where
 * a CAD changed. Namespaces it meets are added awaiting proof of control.
 */
export class SeedImportService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly contracts: Contracts,
    private readonly repos: SeedRepositories,
  ) {
    super(deps);
  }

  async importDomains(ctx: RequestContext, domains: SeedDomain[]): Promise<void> {
    for (const domain of domains) {
      await this.change(ctx, async (tx) => {
        await this.repos.domains.in(tx).upsert(domain);
        return { result: undefined, audit: { action: "domain.imported", subject: domain.id } };
      });
    }
  }

  async importAuthority(ctx: RequestContext, entry: SeedAuthority): Promise<SeedOutcome> {
    this.check(entry);
    const { cad } = entry;
    const status = { registration: "active", operation: "available", ...entry.status } as const;
    const visibility = entry.visibility ?? { level: "public" };
    const statusChange: StatusChange = {
      registration: status.registration,
      operation: status.operation,
      statusReason: status.statusDescription ?? null,
      replacedBy: status.replacedBy ?? null,
    };
    const namespace = namespaceOf(cad.authorityId);

    return this.change(ctx, async (tx) => {
      const existing = await this.repos.authorities.in(tx).find(cad.authorityId);
      if (!existing && !(await this.repos.namespaces.in(tx).exists(namespace))) {
        await this.repos.namespaces.in(tx).addPending(namespace, NamespaceChallenge.for(namespace));
      }
      const outcome = await this.repos.publication.publish(tx, {
        authorityId: cad.authorityId,
        cad: cad as unknown as PublicationInput["cad"],
        ...VisibilitySetting.toStored(visibility),
        publishedBy: ctx.caller.actor,
        initialStatus: statusChange,
      });
      if (outcome.created) {
        return { result: "created" as const, audit: { action: "authority.imported", subject: cad.authorityId, detail: { version: 1 } } };
      }
      const statusChanged =
        existing?.registration !== statusChange.registration ||
        existing.operation !== statusChange.operation ||
        existing.statusReason !== statusChange.statusReason ||
        existing.replacedBy !== statusChange.replacedBy;
      if (statusChanged) await this.repos.writer.in(tx).setStatus(outcome.ref, statusChange);
      const { version, changedFields, visibilityChanged, droppedClaims } = outcome;
      if (!changedFields.length && !statusChanged && !visibilityChanged) return { result: "unchanged" as const, audit: undefined };
      return {
        result: "updated" as const,
        audit: { action: "authority.imported", subject: cad.authorityId, detail: { version, changedFields, statusChanged, visibilityChanged, droppedVerifications: droppedClaims } },
      };
    });
  }

  private check(entry: SeedAuthority): void {
    const failures: CheckResult[] = [];
    const issues = DeclaredCad.check(this.contracts, entry.cad);
    failures.push(...issues.map((i) => ({ check: "schema" as const, passed: false, path: `/cad${i.path}`, message: i.message })));
    // Decision 16: the specification accepts any URI; this registry registers urn:car:<namespace>:<name> only.
    if (!this.contracts.schemaValidator("AuthorityId")(entry.cad?.authorityId).ok) {
      failures.push({ check: "identifier", passed: false, path: "/cad/authorityId", message: "must have the form urn:car:<namespace>:<name>" });
    }
    if (Buffer.byteLength(JSON.stringify(entry.cad), "utf8") > MAX_CAD_BYTES) {
      failures.push({ check: "schema", passed: false, path: "/cad", message: `is larger than ${MAX_CAD_BYTES / 1024} KB` });
    }
    if (entry.visibility) {
      const visibility = this.contracts.schemaValidator("Visibility")(entry.visibility);
      if (!visibility.ok) failures.push(...visibility.issues.map((i) => ({ check: "schema" as const, passed: false, path: `/visibility${i.path}`, message: i.message })));
    }
    if (failures.length) throw new ChecksFailedError(failures, `${entry.cad?.authorityId ?? "An authority"} does not match the contract.`);
  }
}
