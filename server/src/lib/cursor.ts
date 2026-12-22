import { createHash } from "node:crypto";
import { BadRequestError } from "./errors.js";

/**
 * Opaque paging cursors (F4). A cursor carries the sort key of the last item returned and the query it belongs to,
 * so it cannot be replayed against a different query.
 */
interface CursorBody {
  v: 1;
  /** Hash of the query the cursor belongs to. */
  q: string;
  /** Sort key values of the last item returned. */
  k: (string | number)[];
}

export const Cursor = {
  encode(queryKey: string, key: (string | number)[]): string {
    const body: CursorBody = { v: 1, q: queryKey, k: key };
    return Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  },

  /** A short fingerprint of a query (its filters and sort, not its limit or cursor), to bind cursors to it. */
  queryKey(query: Record<string, unknown>): string {
    const stable = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(stable)
        : value && typeof value === "object"
          ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable((value as Record<string, unknown>)[k])]))
          : value;
    return createHash("sha256").update(JSON.stringify(stable(query))).digest("base64url").slice(0, 16);
  },

  decode(cursor: string, queryKey: string): (string | number)[] {
    let body: CursorBody;
    try {
      body = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as CursorBody;
    } catch {
      throw new BadRequestError("The cursor is not valid.", undefined, "invalid-cursor");
    }
    if (body?.v !== 1 || !Array.isArray(body.k) || body.k.some((x) => typeof x !== "string" && typeof x !== "number")) {
      throw new BadRequestError("The cursor is not valid.", undefined, "invalid-cursor");
    }
    if (body.q !== queryKey) {
      throw new BadRequestError("The cursor belongs to a different query.", undefined, "invalid-cursor");
    }
    return body.k;
  },
};

/** One page of results in the contract's shape (AuthorityPage, DomainPage and the rest). */
export interface Page<T> {
  items: T[];
  completeness: "complete" | "partial";
  nextCursor?: string;
  total?: number;
}

/**
 * Builds a page from rows fetched with limit + 1: the extra row only proves there is more. nextCursor is present
 * exactly when completeness is partial.
 */
export function toPage<R, T>(
  rows: R[],
  limit: number,
  options: { queryKey: string; keyOf: (row: R) => (string | number)[]; map: (row: R) => T; total?: number },
): Page<T> {
  const more = rows.length > limit;
  const kept = more ? rows.slice(0, limit) : rows;
  const page: Page<T> = { items: kept.map(options.map), completeness: more ? "partial" : "complete" };
  const last = kept.at(-1);
  if (more && last !== undefined) page.nextCursor = Cursor.encode(options.queryKey, options.keyOf(last));
  if (options.total !== undefined) page.total = options.total;
  return page;
}
