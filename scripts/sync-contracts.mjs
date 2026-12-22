// Copies the CAR contract files into contracts/ and checks them.
// Usage: npm run contracts:sync -- <source folder>
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";

const FILES = ["car-openapi.yaml", "car-mcp-tools.json"];
const source = process.argv[2];
if (!source) {
  console.error("Usage: npm run contracts:sync -- <source folder>");
  process.exit(1);
}
const target = resolve(import.meta.dirname, "..", "contracts");

for (const file of FILES) {
  const from = join(source, file);
  if (!existsSync(from)) {
    console.error(`Missing ${from}`);
    process.exit(1);
  }
}

const openapi = parse(readFileSync(join(source, FILES[0]), "utf8"));
const missing = [];
for (const [path, item] of Object.entries(openapi.paths ?? {})) {
  for (const [method, op] of Object.entries(item)) {
    if (!op.operationId) missing.push(`${method.toUpperCase()} ${path}`);
  }
}
if (missing.length) {
  console.error(`Operations without operationId:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
const tools = JSON.parse(readFileSync(join(source, FILES[1]), "utf8"));
if (!Array.isArray(tools.tools)) {
  console.error("car-mcp-tools.json has no tools array");
  process.exit(1);
}

for (const file of FILES) {
  const before = existsSync(join(target, file)) ? readFileSync(join(target, file), "utf8") : "";
  copyFileSync(join(source, file), join(target, file));
  const after = readFileSync(join(target, file), "utf8");
  console.log(`${file}: ${before === after ? "unchanged" : "updated"}`);
}
