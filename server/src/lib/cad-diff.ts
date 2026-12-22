import { isDeepStrictEqual } from "node:util";

/** The top-level CAD fields that differ between two versions, sorted (F14: show what changed). */
export function changedFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => !isDeepStrictEqual(before[key], after[key])).sort();
}
