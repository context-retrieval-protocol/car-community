// Takes a version of the CAR specification's JSON Schemas into contracts/schemas and checks them.
// Usage: npm run contracts:sync -- <folder holding the specification's *.schema.json files>
//
// The schemas are copied unchanged, as the specification publishes them. The script refuses a set where a schema has
// no $id, does not compile as JSON Schema 2020-12, or where car-openapi.yaml or car-mcp-tools.json refers to a schema
// file the set no longer has. It lists what changed; a changed $id means a new schema version (CAR section 22).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire(join(import.meta.dirname, "..", "server", "package.json"));
const { Ajv2020 } = require("ajv/dist/2020.js");
const addFormats = require("ajv-formats").default ?? require("ajv-formats");

const source = process.argv[2];
if (!source) {
  console.error("Usage: npm run contracts:sync -- <folder holding the specification's *.schema.json files>");
  process.exit(1);
}
const contracts = resolve(import.meta.dirname, "..", "contracts");
const target = join(contracts, "schemas");
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const files = readdirSync(source).filter((f) => f.endsWith(".schema.json")).sort();
if (!files.length) fail(`No *.schema.json files in ${source}`);
const schemas = new Map(files.map((f) => [f, JSON.parse(readFileSync(join(source, f), "utf8"))]));
for (const [file, schema] of schemas) if (typeof schema.$id !== "string") fail(`${file} has no $id`);

// The same validator settings the service uses (server/src/lib/contracts.ts).
const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, strictTypes: false, allowUnionTypes: true });
addFormats(ajv);
for (const schema of schemas.values()) ajv.addSchema(schema);
for (const [file, schema] of schemas) {
  try {
    ajv.getSchema(schema.$id);
  } catch (error) {
    fail(`${file} does not compile: ${error.message}`);
  }
}

const referenced = new Set(
  [readFileSync(join(contracts, "car-openapi.yaml"), "utf8"), readFileSync(join(contracts, "car-mcp-tools.json"), "utf8")]
    .flatMap((text) => [...text.matchAll(/\.\/schemas\/([A-Za-z0-9._-]+\.schema\.json)/g)].map((m) => m[1])),
);
const lost = [...referenced].filter((file) => !schemas.has(file));
if (lost.length) fail(`The contract refers to schemas this set does not have:\n  ${lost.join("\n  ")}`);

for (const [file, schema] of schemas) {
  const path = join(target, file);
  const before = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
  writeFileSync(path, `${JSON.stringify(schema, null, 2)}\n`);
  const state = !before ? "added" : JSON.stringify(before) === JSON.stringify(schema) ? "unchanged" : before.$id === schema.$id ? "updated" : `new version (${schema.$id})`;
  console.log(`${file}: ${state}`);
}
const kept = readdirSync(target).filter((f) => f.endsWith(".schema.json") && !schemas.has(f));
if (kept.length) console.log(`Not in this set, left in place: ${kept.join(", ")}`);
