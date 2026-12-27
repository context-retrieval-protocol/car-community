import type { PageRequest, Visibility } from "../../lib/contract-types.js";
import { VisibilitySetting } from "../../lib/visibility-setting.js";
import type { components } from "../../generated/contract.js";
import type { Contracts } from "../../lib/contracts.js";
import { Cursor, toPage } from "../../lib/cursor.js";
import { BadRequestError, ConflictError, ForbiddenError, PreconditionFailedError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityRepository } from "../../repositories/authority.repository.js";
import { DraftRepository, type DraftRow, type DraftState, namespaceOf, type VisibilityLevel } from "../../repositories/draft.repository.js";
import { MAX_CAD_BYTES } from "../seed/seed-import.service.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import { DraftAccess, EDITABLE } from "./draft-access.js";
import type { DraftChecks } from "./draft-checks.js";
import type { Draft, DraftPresenter } from "./draft-presenter.js";

export type { Draft } from "./draft-presenter.js";
export type DraftInput = components["schemas"]["DraftInput"];
export type DraftPage = components["schemas"]["DraftPage"];
export type CheckReport = components["schemas"]["CheckReport"];

/**
 * Drafts (F9 to F12): a new authority or a change to one, prepared before submission. A draft belongs to the namespace
 * of its identifier: publishers work on drafts under their namespaces, reviewers and administrators see all. There is
 * at most one open draft per authority, and its identifier is fixed once it was first submitted.
 */
export class DraftService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly drafts: DraftRepository,
    private readonly authorities: AuthorityRepository,
    private readonly checks: DraftChecks,
    private readonly contracts: Contracts,
    private readonly presenter: DraftPresenter,
  ) {
    super(deps);
  }

  async list(ctx: RequestContext, query: PageRequest & { state?: DraftState; authorityId?: string }): Promise<DraftPage> {
    const namespaces = ctx.caller.listedNamespaces();
    const states = query.state ? [query.state] : [];
    const filter = { namespaces, states, ...(query.authorityId ? { authorityId: query.authorityId } : {}) };
    const queryKey = Cursor.queryKey({ drafts: namespaces ?? "all", states, authorityId: query.authorityId ?? null });
    const after = query.cursor ? Cursor.decode(query.cursor, queryKey) : undefined;
    const [rows, total] = await Promise.all([
      this.drafts.list(filter, query.limit, after ? { at: String(after[0]), id: String(after[1]) } : undefined),
      this.drafts.count(filter),
    ]);
    const entries = await Promise.all(rows.map((row) => this.presenter.entry(row)));
    const byId = new Map(entries.map((e) => [e.id, e]));
    return toPage(rows, query.limit, { queryKey, keyOf: (r) => [DraftRepository.sortTime(r, states).toISOString(), r.id], map: (r) => byId.get(r.id) as Draft, total });
  }

  /** Starts a draft: a new authority, or a change to a published one when the identifier is already registered. */
  async create(ctx: RequestContext, input: DraftInput, evidence?: string[]): Promise<{ draft: Draft; etag: string }> {
    const content = { ...this.content(ctx, input), ...(evidence ? { registrationEvidence: evidence } : {}) };
    const current = await this.authorities.find(content.authorityId);
    const row = await this.change(ctx, async (tx) => {
      const drafts = this.drafts.in(tx);
      if (await drafts.findOpen(content.authorityId)) throw new ConflictError("This authority already has an open draft. Work on that one.", "draft-exists");
      const created = await drafts.create({ ...content, baseVersion: current?.currentVersion ?? null, createdBy: ctx.caller.actor });
      return { result: created, audit: { action: "draft.created", subject: content.authorityId, detail: { draftId: created.id } } };
    });
    return { draft: await this.presenter.entry(row), etag: DraftAccess.etag(row) };
  }

  async get(ctx: RequestContext, id: string): Promise<{ draft: Draft; etag: string }> {
    const row = DraftAccess.visible(ctx, await this.drafts.find(id));
    return { draft: await this.presenter.entry(row), etag: DraftAccess.etag(row) };
  }

  /** Saves the whole draft, if nobody saved since the ETag the caller read (412 otherwise). Earlier checks are cleared. */
  async save(ctx: RequestContext, id: string, ifMatch: string | undefined, input: DraftInput, evidence?: string[]): Promise<{ draft: Draft; etag: string }> {
    const row = DraftAccess.visible(ctx, await this.drafts.find(id));
    if (!EDITABLE.includes(row.state)) throw new ConflictError("A draft in review or published cannot be changed.", "draft-not-editable");
    const content = { ...this.content(ctx, input), ...(evidence ? { registrationEvidence: evidence } : {}) };
    if (content.authorityId !== row.authorityId && (row.baseVersion !== null || row.submittedAt)) {
      throw new ConflictError("The identifier is fixed once the authority is published or the draft was submitted.", "identifier-fixed");
    }
    // The save itself only applies at this revision, so a stale ETag, or a save racing this one, gets 412.
    const revision = DraftAccess.revisionOf(ifMatch);
    const saved = await this.change(ctx, async (tx) => {
      const drafts = this.drafts.in(tx);
      if (content.authorityId !== row.authorityId && (await drafts.findOpen(content.authorityId, id))) {
        throw new ConflictError("Another open draft uses this identifier.", "draft-exists");
      }
      if (!(await drafts.save(id, revision, content))) throw new PreconditionFailedError();
      return { result: (await drafts.find(id)) as DraftRow, audit: { action: "draft.saved", subject: content.authorityId, detail: { draftId: id } } };
    });
    return { draft: await this.presenter.entry(saved), etag: DraftAccess.etag(saved) };
  }

  async delete(ctx: RequestContext, id: string): Promise<void> {
    const row = DraftAccess.visible(ctx, await this.drafts.find(id));
    if (!EDITABLE.includes(row.state)) throw new ConflictError("Only a draft not in review can be discarded.", "draft-not-editable");
    await this.change(ctx, async (tx) => {
      await this.drafts.in(tx).delete(id);
      return { result: undefined, audit: { action: "draft.discarded", subject: row.authorityId, detail: { draftId: id } } };
    });
  }

  /** Runs the six checks now and keeps their results with the draft. */
  async check(ctx: RequestContext, id: string): Promise<CheckReport> {
    const row = DraftAccess.visible(ctx, await this.drafts.find(id));
    const checks = await this.checks.run(ctx, row);
    await this.drafts.recordChecks(id, checks);
    return { passed: checks.every((c) => c.passed), checks };
  }

  /** What a draft holds, checked only as far as saving needs: a size, and an identifier under a namespace the caller may use. */
  content(ctx: RequestContext, input: DraftInput): { authorityId: string; cad: Record<string, unknown>; visibilityLevel: VisibilityLevel; visibilityGroups: string[] } {
    const cad = input.cad as Record<string, unknown>;
    if (Buffer.byteLength(JSON.stringify(cad), "utf8") > MAX_CAD_BYTES) {
      throw new BadRequestError(`A CAD is at most ${MAX_CAD_BYTES / 1024} KB.`, [{ check: "schema", passed: false, path: "/body/cad", message: "is too large" }], "too-large");
    }
    const authorityId = typeof cad.authorityId === "string" ? cad.authorityId : "";
    if (!this.contracts.schemaValidator("AuthorityId")(authorityId).ok) {
      throw new BadRequestError("A draft needs its identifier, urn:car:<namespace>:<name>, from the start.", [
        { check: "identifier", passed: false, path: "/body/cad/authorityId", message: "must have the form urn:car:<namespace>:<name>" },
      ], "identifier-required");
    }
    if (!ctx.caller.mayPublishUnder(namespaceOf(authorityId))) {
      throw new ForbiddenError(`You may not publish under ${namespaceOf(authorityId)}.`, "namespace-not-allowed");
    }
    if (!ctx.caller.mayPublish(authorityId)) {
      throw new ForbiddenError(`You may publish only some names under ${namespaceOf(authorityId)}, and not ${authorityId}.`, "authority-not-allowed");
    }
    return { authorityId, cad, ...VisibilitySetting.toStored(input.visibility as Visibility) };
  }
}
