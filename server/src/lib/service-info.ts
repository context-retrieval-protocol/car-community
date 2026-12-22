import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The service's name and version, as MCP server/discover and initialize report them. */
export const SERVICE_INFO = (() => {
  // src/lib or dist/lib -> server/package.json
  const pkg = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "package.json"), "utf8")) as { version: string };
  return { name: "car-community", title: "Context Authority Registry", version: pkg.version };
})();
