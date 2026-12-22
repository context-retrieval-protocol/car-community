import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import { runMigrations } from "graphile-worker";
import pg from "pg";

/**
 * Brings the database up to date. Run before each start of a new version: npm run migrate.
 *
 * 1. The registry's tables, through Prisma Migrate, as the database owner (DATABASE_MIGRATION_URL). The application
 *    role gets only the rights the migrations grant it; it cannot change the audit log.
 * 2. graphile-worker's job tables, as the application role (DATABASE_URL), in a schema the owner hands to car_app.
 *    graphile-worker protects its tables with row-level security that only their owner passes, so the service must
 *    own them; and its migrations always issue CREATE SCHEMA IF NOT EXISTS, which needs the CREATE right on the
 *    database, so car_app is given that right.
 */
async function migrate(): Promise<void> {
  const ownerUrl = process.env.DATABASE_MIGRATION_URL;
  const serviceUrl = process.env.DATABASE_URL;
  if (!ownerUrl) throw new Error("DATABASE_MIGRATION_URL is not set");
  if (!serviceUrl) throw new Error("DATABASE_URL is not set");

  const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  const result = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: serverDir, stdio: "inherit", env: process.env });
  if (result.status !== 0) throw new Error("Prisma migrations failed");

  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  try {
    await owner.query(`
      DO $$ BEGIN EXECUTE format('GRANT CREATE ON DATABASE %I TO car_app', current_database()); END $$;
      CREATE SCHEMA IF NOT EXISTS graphile_worker AUTHORIZATION car_app;
    `);
  } finally {
    await owner.end();
  }
  await runMigrations({ connectionString: serviceUrl });
}

migrate()
  .then(() => process.stdout.write("Database is up to date.\n"))
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
