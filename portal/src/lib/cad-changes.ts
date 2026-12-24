import type { Change } from "@/services/registry.service";

/** The Field column of a list of changes: a CAD field, named as the Register form names it. Longest path first. */
const FIELD_LABEL: [string, string][] = [
  ["/scope/description", "What it covers"],
  ["/scope/limitations", "Does not cover"],
  ["/scope/boundaries", "Boundaries"],
  ["/scope/resourceTypeIds", "Resource types"],
  ["/scope/inclusions", "Includes"],
  ["/scope/exclusions", "Excludes"],
  ["/protocolSupport/mcp", "MCP versions"],
  ["/protocolSupport/crp", "CRP versions"],
  ["/semanticModel/discovery", "CRP entry reference"],
  ["/semanticModel/definitionCategories", "Definitions offered"],
  ["/semanticModel", "Semantic model"],
  ["/extensions/car:definitionIndex", "Definition index"],
  ["/publisher", "Publisher"],
  ["/mcpEndpoints", "Endpoints"],
  ["/capabilities", "Capabilities"],
  ["/domains", "Domains"],
  ["/documentation", "Documentation"],
  ["/description", "Description"],
  ["/name", "Name"],
  ["/scope", "Scope"],
  ["/extensions", "Extensions"],
];

export function changeField(path: string): string {
  const known = FIELD_LABEL.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  if (known) return known[1];
  // Anything else: its pointer, readable ("/resourceReferences" reads "resourceReferences").
  return path
    .replace(/^\//, "")
    .split("/")
    .map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"))
    .join(" / ");
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const uris = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((e) => (e && typeof e === "object" && "uri" in e ? String((e as { uri: unknown }).uri) : "")).filter(Boolean) : [];

/** One line of a Before or After cell; a note (an endpoint added or removed) reads smaller, under the line above. */
export interface ChangeLine {
  text: string;
  note?: boolean;
}

/**
 * The lines a Before or After cell shows: a list of words one item a line, a list of endpoints as a count with the
 * addresses added or removed.
 */
export function changeValue(change: Change, side: "before" | "after"): ChangeLine[] {
  const value = change[side];
  if (value === undefined) return [];
  if (change.path === "/mcpEndpoints" && Array.isArray(value)) {
    const other = uris(side === "before" ? change.after : change.before);
    const own = uris(value);
    const marked = own.filter((u) => !other.includes(u)).map((u) => ({ text: `${side === "after" ? "+" : "−"} ${u}`, note: true }));
    return [{ text: plural(value.length, "endpoint", "endpoints") }, ...marked];
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return [{ text: String(value) }];
  if (Array.isArray(value)) {
    if (!value.length) return [{ text: "None" }];
    if (value.every((v) => typeof v === "string")) return value.map((text) => ({ text }));
    // Lists of named things (domains) by their names.
    if (value.every((v) => v && typeof v === "object" && "name" in v)) return value.map((v) => ({ text: String((v as { name: unknown }).name) }));
  }
  return [{ text: JSON.stringify(value) }];
}
