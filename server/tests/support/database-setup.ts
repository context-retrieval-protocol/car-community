import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { TEST_ENV } from "./env.js";

/** Vitest global setup: empties the test database and runs the real migrations on it, as an operator would. */
export default async function setup(): Promise<void> {
  const owner = new pg.Client({ connectionString: TEST_ENV.DATABASE_MIGRATION_URL });
  await owner.connect();
  try {
    await owner.query("DROP SCHEMA IF EXISTS graphile_worker CASCADE; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  } finally {
    await owner.end();
  }
  const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const result = spawnSync(process.execPath, ["--import", "tsx", "src/scripts/migrate.ts"], {
    cwd: serverDir,
    env: { ...process.env, ...TEST_ENV },
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`Test database migration failed:\n${result.stdout}\n${result.stderr}`);
}
