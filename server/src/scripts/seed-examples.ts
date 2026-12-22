import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import { config } from "../config/config.js";
import { createContainer } from "../container.js";
import { Caller } from "../lib/caller.js";
import { logger } from "../lib/logger.js";
import type { SeedAuthority, SeedDomain } from "../services/seed/seed-import.service.js";

/**
 * Imports the example domains and authorities in examples/ (or EXAMPLES_DIR): npm run seed:examples.
 * Safe to run again: only what changed is written.
 */
async function seed(): Promise<void> {
  const dir = resolve(process.env.EXAMPLES_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "examples"));
  const container = createContainer(config(), { inMemoryRateLimits: true });
  const log = logger("seed");
  const ctx = { requestId: "seed-examples", caller: Caller.system("seed"), log };
  try {
    const domains = JSON.parse(readFileSync(join(dir, "domains.json"), "utf8")) as SeedDomain[];
    await container.services.seed.importDomains(ctx, domains);
    const files = readdirSync(join(dir, "authorities")).filter((f) => f.endsWith(".json")).sort();
    for (const file of files) {
      const entry = JSON.parse(readFileSync(join(dir, "authorities", file), "utf8")) as SeedAuthority;
      const outcome = await container.services.seed.importAuthority(ctx, entry);
      log.info({ authorityId: entry.cad.authorityId, outcome }, "Imported");
    }
    log.info({ domains: domains.length, authorities: files.length }, "Seed import finished");
  } finally {
    await container.close();
  }
}

seed().catch((err: unknown) => {
  logger("seed").fatal({ err }, "Seed import failed");
  process.exit(1);
});
