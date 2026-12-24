import { Prisma } from "../generated/prisma/client.js";
import type { CheckResult } from "../lib/errors.js";
import { BaseRepository } from "./base.repository.js";

export type DraftState = "draft" | "in_review" | "returned" | "published";
export type VisibilityLevel = "public" | "signed_in" | "groups";

export interface DraftRow {
  id: string;
  authorityId: string;
  baseVersion: number | null;
  state: DraftState;
  cad: Record<string, unknown>;
  visibilityLevel: VisibilityLevel;
  visibilityGroups: string[];
  checks: CheckResult[];
  reviewNote: string | null;
  createdBy: string;
  submittedBy: string | null;
  submittedAt: Date | null;
  revision: number;
  updatedAt: Date;
}

export interface DraftContent {
  authorityId: string;
  cad: Record<string, unknown>;
  visibilityLevel: VisibilityLevel;
  visibilityGroups: string[];
}

/** The namespace of an identifier urn:car:<namespace>:<name>. */
export const namespaceOf = (authorityId: string): string => authorityId.split(":")[2] ?? "";

const SELECT = {
  id: true,
  authorityId: true,
  baseVersion: true,
  state: true,
  cad: true,
  visibilityLevel: true,
  visibilityGroups: true,
  checks: true,
  reviewNote: true,
  createdBy: true,
  submittedBy: true,
  submittedAt: true,
  revision: true,
  updatedAt: true,
} as const;

/** Drafts: proposed CADs, at most one open per authority (a partial unique index in SQL). */
export class DraftRepository extends BaseRepository {
  async find(id: string): Promise<DraftRow | undefined> {
    return ((await this.client.draft.findUnique({ where: { id }, select: SELECT })) ?? undefined) as DraftRow | undefined;
  }

  /** The open draft of an authority, if there is one. */
  async findOpen(authorityId: string, except?: string): Promise<DraftRow | undefined> {
    const row = await this.client.draft.findFirst({
      where: { authorityId, state: { in: ["draft", "in_review", "returned"] }, ...(except ? { id: { not: except } } : {}) },
      select: SELECT,
    });
    return (row ?? undefined) as DraftRow | undefined;
  }

  /** Drafts newest first, under the given namespaces (all when undefined), in the given states (all when empty). */
  async list(namespaces: readonly string[] | undefined, states: DraftState[], limit: number, after?: { updatedAt: string; id: string }): Promise<DraftRow[]> {
    const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (namespaces) conditions.push(Prisma.sql`split_part(authority_id, ':', 3) = ANY(${[...namespaces]}::text[])`);
    if (states.length) conditions.push(Prisma.sql`state::text = ANY(${states}::text[])`);
    if (after) conditions.push(Prisma.sql`(updated_at < ${after.updatedAt}::timestamptz OR (updated_at = ${after.updatedAt}::timestamptz AND id > ${after.id}::uuid))`);
    const ids = await this.client.$queryRaw<{ id: string }[]>`
      SELECT id FROM drafts WHERE ${Prisma.join(conditions, " AND ")} ORDER BY updated_at DESC, id LIMIT ${BaseRepository.fetchSize(limit)}`;
    const rows = (await this.client.draft.findMany({ where: { id: { in: ids.map((r) => r.id) } }, select: SELECT })) as unknown as DraftRow[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((r) => byId.get(r.id) as DraftRow);
  }

  async count(namespaces: readonly string[] | undefined, states: DraftState[]): Promise<number> {
    const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (namespaces) conditions.push(Prisma.sql`split_part(authority_id, ':', 3) = ANY(${[...namespaces]}::text[])`);
    if (states.length) conditions.push(Prisma.sql`state::text = ANY(${states}::text[])`);
    const rows = await this.client.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM drafts WHERE ${Prisma.join(conditions, " AND ")}`;
    return rows[0]?.n ?? 0;
  }

  async create(content: DraftContent & { baseVersion: number | null; createdBy: string }): Promise<DraftRow> {
    const data = { ...content, cad: content.cad as Prisma.InputJsonValue };
    return (await this.client.draft.create({ data, select: SELECT })) as unknown as DraftRow;
  }

  /** Saves new content if the draft is still at the revision read; false when someone saved in between. */
  async save(id: string, revision: number, content: DraftContent): Promise<boolean> {
    const result = await this.client.draft.updateMany({
      where: { id, revision },
      data: { ...content, cad: content.cad as Prisma.InputJsonValue, checks: [], revision: { increment: 1 } },
    });
    return result.count === 1;
  }

  async recordChecks(id: string, checks: CheckResult[]): Promise<void> {
    await this.client.draft.update({ where: { id }, data: { checks: checks as unknown as Prisma.InputJsonValue } });
  }

  async delete(id: string): Promise<void> {
    await this.client.draft.delete({ where: { id } });
  }
}
