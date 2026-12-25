import { parseArgs } from "node:util";
import { runSmokeChecks, type SmokeTarget, smokeTarget } from "../smoke/smoke-checks.js";

const USAGE = `Checks a deployed registry from the outside. Read-only.

  node dist/scripts/smoke-test.js <registry-url> [--mcp <mcp-url>] [--alias <url>]...

  <registry-url>  where the portal and REST API are served, e.g. https://registry.example.org
  --mcp           the MCP endpoint (default: <registry-url>/mcp)
  --alias         a hostname that must redirect permanently to the registry; repeat for more

Discovery must be open to anonymous callers on the target. Exits 1 when any check fails.
`;

function target(argv: string[]): SmokeTarget {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { mcp: { type: "string" }, alias: { type: "string", multiple: true }, help: { type: "boolean" } },
  });
  if (values.help || positionals.length !== 1) {
    process.stdout.write(USAGE);
    process.exit(values.help ? 0 : 2);
  }
  return smokeTarget(positionals[0]!, { ...(values.mcp ? { mcp: values.mcp } : {}), aliases: values.alias ?? [] });
}

async function main(): Promise<void> {
  const results = await runSmokeChecks(target(process.argv.slice(2)));
  for (const r of results) process.stdout.write(r.ok ? `ok    ${r.name}\n` : `FAIL  ${r.name}\n      ${r.detail}\n`);
  const failed = results.filter((r) => !r.ok).length;
  process.stdout.write(failed ? `${failed} of ${results.length} checks failed.\n` : `All ${results.length} checks passed.\n`);
  if (failed) process.exit(1);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(2);
});
