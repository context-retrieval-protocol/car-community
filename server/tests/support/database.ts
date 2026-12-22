import pg from "pg";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { createDb } from "../../src/lib/db.js";
import { TEST_ENV } from "./env.js";

/** The service's own client, connected as the restricted application role. */
export function testDb(): PrismaClient {
  return createDb(TEST_ENV.DATABASE_URL ?? "", 4);
}

/** A raw connection as the application role, for checking what the database itself allows. */
export async function asApplicationRole<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: TEST_ENV.DATABASE_URL });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}
