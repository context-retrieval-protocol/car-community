import { isDeepStrictEqual } from "node:util";

/** One difference between two CADs: a JSON Pointer to the field, and its value before and after (absent when missing). */
export interface CadChange {
  path: string;
  before?: unknown;
  after?: unknown;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** RFC 6901: "~" and "/" in a key are escaped. */
const pointerKey = (key: string): string => key.replaceAll("~", "~0").replaceAll("/", "~1");

/** The top-level CAD fields that differ between two versions, sorted (F14: show what changed). */
export function changedFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => !isDeepStrictEqual(before[key], after[key])).sort();
}

/**
 * Every field that differs between two CADs, sorted by path (F14). Objects are compared field by field, so a change to
 * the scope's limitations reads as /scope/limitations; lists, such as the endpoints, are compared whole.
 */
export function cadChanges(before: Record<string, unknown>, after: Record<string, unknown>): CadChange[] {
  const changes: CadChange[] = [];
  const walk = (path: string, a: Record<string, unknown>, b: Record<string, unknown>): void => {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const left = a[key];
      const right = b[key];
      if (isDeepStrictEqual(left, right)) continue;
      const at = `${path}/${pointerKey(key)}`;
      if (isPlainObject(left) && isPlainObject(right)) {
        walk(at, left, right);
        continue;
      }
      changes.push({ path: at, ...(key in a ? { before: left } : {}), ...(key in b ? { after: right } : {}) });
    }
  };
  walk("", before, after);
  return changes;
}
