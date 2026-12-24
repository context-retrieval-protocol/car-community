import type { components } from "../../generated/contract.js";
import type { PageRequest } from "../../lib/contract-types.js";
import { Cursor, toPage } from "../../lib/cursor.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuditEventRepository, AuditFilter, AuditRow } from "../../repositories/audit-event.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";

type AuditEvent = components["schemas"]["AuditEvent"];
type AuditPage = components["schemas"]["AuditPage"];

export interface AuditQuery extends PageRequest {
  q?: string;
  group?: keyof typeof GROUPS;
  action?: string;
  actor?: string;
  subject?: string;
  from?: string;
  to?: string;
}

/** The kinds of action the Audit log page filters by, as action prefixes. */
const GROUPS = {
  published: ["draft.", "authority."],
  verified: ["verification."],
  access: ["role.", "namespace.", "domain.", "settings.", "alert.", "audit."],
} as const;

/** How many events one export holds at most, and reads at a time. */
const EXPORT_LIMIT = 100_000;
const EXPORT_BATCH = 1000;

const CSV_COLUMNS = ["at", "actor", "actorName", "action", "subject", "subjectName", "detail"] as const;

/** A CSV field: quoted when it holds a comma, quote or line break; a formula-like start is defused for spreadsheets. */
export function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * The audit log (F25, N9): every change, who made it and when, newest first. It is read here and never changed; it
 * can be searched and exported as CSV. Events older than the retention period are removed by the daily prune only.
 */
export class AuditService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly events: AuditEventRepository,
  ) {
    super(deps);
  }

  async list(_ctx: RequestContext, query: AuditQuery): Promise<AuditPage> {
    const filter = AuditService.filter(query);
    const queryKey = Cursor.queryKey({ audit: { ...filter, from: query.from ?? null, to: query.to ?? null } });
    const after = query.cursor ? Cursor.decode(query.cursor, queryKey) : undefined;
    const [rows, total] = await Promise.all([
      this.events.list(filter, query.limit + 1, after ? { at: String(after[0]), id: String(after[1]) } : undefined),
      this.events.count(filter),
    ]);
    return toPage(rows, query.limit, { queryKey, keyOf: (r) => [r.at.toISOString(), r.id], map: AuditService.entry, total });
  }

  /** Every match as CSV, newest first, up to 100,000 events. */
  async csv(_ctx: RequestContext, query: AuditQuery): Promise<string> {
    const filter = AuditService.filter(query);
    const lines = [CSV_COLUMNS.join(",")];
    let after: { at: string; id: string } | undefined;
    while (lines.length <= EXPORT_LIMIT) {
      const rows = await this.events.list(filter, Math.min(EXPORT_BATCH, EXPORT_LIMIT + 1 - lines.length), after);
      for (const row of rows) {
        const event = AuditService.entry(row);
        lines.push(CSV_COLUMNS.map((c) => csvField(c === "detail" ? (event.detail ? JSON.stringify(event.detail) : "") : String(event[c] ?? ""))).join(","));
      }
      const last = rows.at(-1);
      if (!last || rows.length < EXPORT_BATCH) break;
      after = { at: last.at.toISOString(), id: last.id };
    }
    return `${lines.join("\r\n")}\r\n`;
  }

  private static filter(query: AuditQuery): AuditFilter {
    return {
      ...(query.q?.trim() ? { q: query.q.trim() } : {}),
      ...(query.group ? { actionPrefixes: [...GROUPS[query.group]] } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.actor ? { actor: query.actor } : {}),
      ...(query.subject ? { subject: query.subject } : {}),
      ...(query.from ? { from: new Date(query.from) } : {}),
      ...(query.to ? { to: new Date(query.to) } : {}),
    };
  }

  static entry(row: AuditRow): AuditEvent {
    return {
      id: row.id,
      at: row.at.toISOString(),
      actor: row.actor,
      ...(row.actorName ? { actorName: row.actorName } : {}),
      action: row.action,
      subject: row.subject,
      ...(row.subjectName ? { subjectName: row.subjectName } : {}),
      ...(row.detail && typeof row.detail === "object" ? { detail: row.detail as AuditEvent["detail"] } : {}),
    };
  }
}
