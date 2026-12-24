import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../../src/config/config.js";
import { createContainer } from "../../src/container.js";
import { Caller } from "../../src/lib/caller.js";
import { logger } from "../../src/lib/logger.js";
import type { SeedAuthority, SeedDomain } from "../../src/services/seed/seed-import.service.js";

/**
 * Fills a load-test database with COUNT authorities (10,000 by default, N1), made from the example authorities with
 * their own identifiers, names, domains and endpoints, all visible to anyone, and turns
 * anonymous discovery on. Authorities sit five to a namespace, each with a different domain, so none overlap (decision 10
 * refuses overlaps; a registry full of them would measure warnings, not discovery). It refuses any database whose name does not end in _load, so it can never touch real data.
 *
 *   DATABASE_URL=postgresql://.../car_load npx tsx tests/load/seed-load.ts
 */
const COUNT = Number(process.env.COUNT ?? 10_000);
const CONCURRENCY = 8;
/** Namespaces the authorities spread over: COUNT / 5, so each holds one authority per example domain. */
const NAMESPACES = Math.ceil(COUNT / 5);
const WORDS = ["retention", "contracts", "privacy", "security", "pricing", "suppliers", "assets", "payroll", "policies", "standards", "risk", "billing"];

async function main(): Promise<void> {
  const config = loadConfig();
  const database = new URL(config.DATABASE_URL).pathname.slice(1);
  if (!database.endsWith("_load")) throw new Error(`Refusing to fill ${database}: the load test only fills a database whose name ends in _load.`);
  const examples = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "examples");
  const domains = JSON.parse(readFileSync(join(examples, "domains.json"), "utf8")) as SeedDomain[];
  const templates = readdirSync(join(examples, "authorities"))
    .map((f) => JSON.parse(readFileSync(join(examples, "authorities", f), "utf8")) as SeedAuthority)
    .filter((e) => (e.status?.registration ?? "active") === "active");
  const container = createContainer(config, { inMemoryRateLimits: true });
  const ctx = { requestId: "seed-load", caller: Caller.system("load-seed"), log: logger("load") };
  try {
    await container.services.seed.importDomains(ctx, domains);
    await container.db.settings.update({ where: { id: 1 }, data: { anonymousDiscovery: true, endpointChecks: false } });
    let next = 0;
    const worker = async () => {
      for (let i = next++; i < COUNT; i = next++) {
        const template = structuredClone(templates[i % templates.length]!);
        const namespace = `ns${i % NAMESPACES}.load.example`;
        const word = WORDS[i % WORDS.length]!;
        const domain = domains[Math.floor(i / NAMESPACES) % domains.length]!;
        const cad = {
          ...template.cad,
          authorityId: `urn:car:${namespace}:authority-${i}`,
          name: `Load ${word} authority ${i}`,
          description: `Authority ${i} for ${word}, generated for the load test.`,
          domains: [domain],
          mcpEndpoints: template.cad.mcpEndpoints.map((e, n) => ({ ...e, uri: `https://authority-${i}.${namespace}/mcp/${n}` })),
        };
        await container.services.seed.importAuthority(ctx, { cad, visibility: { level: "public" } } as SeedAuthority);
        if (i % 1000 === 0) ctx.log.info({ done: i }, "Seeding");
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    ctx.log.info({ authorities: COUNT }, "Load database ready");
  } finally {
    await container.close();
  }
}

main().catch((err: unknown) => {
  logger("load").fatal({ err }, "Load seed failed");
  process.exit(1);
});
