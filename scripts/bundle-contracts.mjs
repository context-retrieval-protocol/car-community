// Usage: node scripts/bundle-contracts.mjs <output.json>
//
// Writes the REST contract as one self-contained OpenAPI document, for the TypeScript type generator only. The CAR
// specification's schemas (contracts/schemas) refer to each other by their $id, which the generator cannot resolve,
// so each is copied in as a component (CarCad, CarAuthorityDiscoveryResponse, ...), each of its $defs as
// <Component>_<name> (CarCad_mcpEndpoint), and every reference is pointed at the copy. The service itself reads the
// files unchanged; nothing here is used at run time.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const out = process.argv[2];
if (!out) {
  console.error("Usage: node scripts/bundle-contracts.mjs <output.json>");
  process.exit(1);
}
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "contracts");
const openapi = parse(readFileSync(join(dir, "car-openapi.yaml"), "utf8"));

const pascal = (file) =>
  "Car" + file.replace(/\.schema\.json$/, "").split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
const files = readdirSync(join(dir, "schemas")).filter((f) => f.endsWith(".schema.json")).sort();
const byFile = new Map(files.map((f) => [f, JSON.parse(readFileSync(join(dir, "schemas", f), "utf8"))]));
const nameOfId = new Map([...byFile].map(([f, s]) => [s.$id, pascal(f)]));

/** The bundled pointer for a reference to the schema `name`, with an optional #fragment. */
function pointer(name, fragment = "") {
  const def = /^#\/\$defs\/([^/]+)$/.exec(fragment);
  if (def) return `#/components/schemas/${name}_${def[1]}`;
  return `#/components/schemas/${name}${fragment ? fragment.slice(1) : ""}`;
}

/** An anyOf or oneOf whose branches only list required properties constrains values, not their type. */
const requiredOnly = (branches) => Array.isArray(branches) && branches.every((b) => b && Object.keys(b).length === 1 && Array.isArray(b.required));

function rewrite(node, own) {
  if (Array.isArray(node)) return node.map((n) => rewrite(n, own));
  if (!node || typeof node !== "object") return node;
  const result = {};
  for (const [key, value] of Object.entries(node)) {
    // The generator would turn such a list into `unknown`; the service still enforces it from the real files.
    if ((key === "anyOf" || key === "oneOf") && requiredOnly(value)) continue;
    if (key !== "$ref" || typeof value !== "string") {
      result[key] = rewrite(value, own);
      continue;
    }
    const [target, hash = ""] = value.split("#");
    const fragment = hash ? `#${hash}` : "";
    if (target === "" && own) result.$ref = pointer(own, fragment);
    else if (target === "") result.$ref = value;
    else if (target.startsWith("./schemas/")) result.$ref = pointer(pascal(target.slice("./schemas/".length)), fragment);
    else if (nameOfId.has(target)) result.$ref = pointer(nameOfId.get(target), fragment);
    else throw new Error(`Cannot bundle the reference ${value}`);
  }
  return result;
}

const schemas = rewrite(openapi.components.schemas);
for (const [file, schema] of byFile) {
  const name = pascal(file);
  const { $schema: _s, $id: _i, $defs = {}, ...body } = schema;
  schemas[name] = rewrite(body, name);
  for (const [def, value] of Object.entries($defs)) schemas[`${name}_${def}`] = rewrite(value, name);
}
const bundled = { ...openapi, paths: rewrite(openapi.paths), components: { ...openapi.components, schemas } };

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(bundled, null, 2));
