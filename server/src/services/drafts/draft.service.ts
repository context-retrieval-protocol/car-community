import { changedFields } from "../../lib/cad-diff.js";
import type { PageRequest, Visibility as VisibilitySetting } from "../../lib/contract-types.js";
import type { components } from "../../generated/contract.js";
import type { Contracts } from "../../lib/contracts.js";
import { Cursor, toPage } from "../../lib/cursor.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, PreconditionFailedError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityRepository } from "../../repositories/authority.repository.js";
import { type DraftRepository, type DraftRow, type DraftState, namespaceOf, type VisibilityLevel } from "../../repositories/draft.repository.js";
import { MAX_CAD_BYTES } from "../seed/seed-import.service.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import type { DraftChecks } from "./draft-checks.js";

export type Draft = components["schemas"]["Draft"];
export type DraftInput = components["schemas"]["DraftInput"];
export type DraftPage = components["schemas"]["DraftPage"];
export type CheckReport = components["schemas"]["CheckReport"];

const EDITABLE: DraftState[] = ["draft", "returned"];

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
  ) {
    super(deps);
  }

  async list(ctx: RequestContext, query: PageRequest & { state?: DraftState }): Promise<DraftPage> {
    const namespaces = ctx.caller.hasRole("reviewer") ? undefined : ctx.caller.publisherNamespaces;
    const states = query.state ? [query.state] : [];
    const queryKey = Cursor.queryKey({ drafts: namespaces ?? "all", states });
    const after = query.cursor ? Cursor.decode(query.cursor, queryKey) : undefined;
    const [rows, total] = await Promise.all([
      this.drafts.list(namespaces, states, query.limit, after ? { updatedAt: String(after[0]), id: String(after[1]) } : undefined),
      this.drafts.count(namespaces, states),
    ]);
    const entries = await Promise.all(rows.map((row) => this.entry(row)));
    const byId = new Map(entries.map((e) => [e.id, e]));
    return toPage(rows, query.limit, { queryKey, keyOf: (r) => [r.updatedAt.toISOString(), r.id], map: (r) => byId.get(r.id) as Draft, total });
  }

  /** Starts a draft: a new authority, or a change to a published one when the identifier is already registered. */
  async create(ctx: RequestContext, input: DraftInput): Promise<{ draft: Draft; etag: string }> {
    const content = this.content(ctx, input);
    const current = await this.authorities.find(content.authorityId);
    const row = await this.change(ctx, async (tx) => {
      const drafts = this.drafts.in(tx);
      if (await drafts.findOpen(content.authorityId)) throw new ConflictError("This authority already has an open draft. Work on that one.", "draft-exists");
      const created = await drafts.create({ ...content, baseVersion: current?.currentVersion ?? null, createdBy: ctx.caller.actor });
      return { result: created, audit: { action: "draft.created", subject: content.authorityId, detail: { draftId: created.id } } };
    });
    return { draft: await this.entry(row), etag: DraftService.etag(row) };
  }

  async get(ctx: RequestContext, id: string): Promise<{ draft: Draft; etag: string }> {
    const row = this.mine(ctx, await this.drafts.find(id));
    return { draft: await this.entry(row), etag: DraftService.etag(row) };
  }

  /** Saves the whole draft, if nobody saved since the ETag the caller read (412 otherwise). Earlier checks are cleared. */
  async save(ctx: RequestContext, id: string, ifMatch: string | undefined, input: DraftInput): Promise<{ draft: Draft; etag: string }> {
    const row = this.mine(ctx, await this.drafts.find(id));
    if (!EDITABLE.includes(row.state)) throw new ConflictError("A draft in review or published cannot be changed.", "draft-not-editable");
    const content = this.content(ctx, input);
    if (content.authorityId !== row.authorityId && (row.baseVersion !== null || row.submittedAt)) {
      throw new ConflictError("The identifier is fixed once the authority is published or the draft was submitted.", "identifier-fixed");
    }
    // The save itself only applies at this revision, so a stale ETag, or a save racing this one, gets 412.
    const revision = DraftService.revisionOf(ifMatch);
    const saved = await this.change(ctx, async (tx) => {
      const drafts = this.drafts.in(tx);
      if (content.authorityId !== row.authorityId && (await drafts.findOpen(content.authorityId, id))) {
        throw new ConflictError("Another open draft uses this identifier.", "draft-exists");
      }
      if (!(await drafts.save(id, revision, content))) throw new PreconditionFailedError();
      return { result: (await drafts.find(id)) as DraftRow, audit: { action: "draft.saved", subject: content.authorityId, detail: { draftId: id } } };
    });
    return { draft: await this.entry(saved), etag: DraftService.etag(saved) };
  }

  async delete(ctx: RequestContext, id: string): Promise<void> {
    const row = this.mine(ctx, await this.drafts.find(id));
    if (!EDITABLE.includes(row.state)) throw new ConflictError("Only a draft not in review can be discarded.", "draft-not-editable");
    await this.change(ctx, async (tx) => {
      await this.drafts.in(tx).delete(id);
      return { result: undefined, audit: { action: "draft.discarded", subject: row.authorityId, detail: { draftId: id } } };
    });
  }

  /** Runs the six checks now and keeps their results with the draft. */
  async check(ctx: RequestContext, id: string): Promise<CheckReport> {
    const row = this.mine(ctx, await this.drafts.find(id));
    const checks = await this.checks.run(ctx, row);
    await this.drafts.recordChecks(id, checks);
    return { passed: checks.every((c) => c.passed), checks };
  }

  /** Changes when the draft is saved. */
  static etag(row: Pick<DraftRow, "revision">): string {
    return `"${row.revision}"`;
  }

  private static revisionOf(ifMatch: string | undefined): number {
    const match = /^(?:W\/)?"(\d+)"$/.exec(ifMatch?.trim() ?? "");
    if (!match) throw new BadRequestError("Send If-Match with the ETag of the draft you read.", undefined, "if-match-required");
    return Number(match[1]);
  }

  /** The draft, if the caller may work on it; one it may not see is not found (F17). */
  private mine(ctx: RequestContext, row: DraftRow | undefined): DraftRow {
    if (!row || !(ctx.caller.hasRole("reviewer") || ctx.caller.mayPublishUnder(namespaceOf(row.authorityId)))) {
      throw new NotFoundError("No draft has this id.");
    }
    return row;
  }

  /** What a draft holds, checked only as far as saving needs: a size, and an identifier under a namespace the caller may use. */
  private content(ctx: RequestContext, input: DraftInput): { authorityId: string; cad: Record<string, unknown>; visibilityLevel: VisibilityLevel; visibilityGroups: string[] } {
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
    const visibility = input.visibility as VisibilitySetting;
    return {
      authorityId,
      cad,
      visibilityLevel: visibility.level === "signed-in" ? "signed_in" : visibility.level,
      visibilityGroups: visibility.level === "groups" ? [...new Set(visibility.groups ?? [])] : [],
    };
  }

  private async entry(row: DraftRow): Promise<Draft> {
    const draft: Draft = {
      id: row.id,
      state: row.state,
      authorityId: row.authorityId,
      cad: row.cad as Draft["cad"],
      visibility: row.visibilityLevel === "groups" ? { level: "groups", groups: row.visibilityGroups } : { level: row.visibilityLevel === "signed_in" ? "signed-in" : "public" },
      checks: row.checks,
      createdBy: row.createdBy,
      updatedAt: row.updatedAt.toISOString(),
    };
    if (row.baseVersion !== null) {
      draft.baseVersion = String(row.baseVersion);
      const base = await this.authorities.find(row.authorityId, row.baseVersion);
      if (base) {
        draft.changes = changedFields(base.cad, row.cad).map((field) => ({
          path: `/${field}`,
          ...(field in base.cad ? { before: base.cad[field] } : {}),
          ...(field in row.cad ? { after: row.cad[field] } : {}),
        }));
      }
    }
    if (row.reviewNote) draft.reviewNote = row.reviewNote;
    if (row.submittedBy) draft.submittedBy = row.submittedBy;
    if (row.submittedAt) draft.submittedAt = row.submittedAt.toISOString();
    return draft;
  }
}
