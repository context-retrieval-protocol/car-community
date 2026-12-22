import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../generated/prisma/client.js";
import { config } from "../config/config.js";

/** The database client, or a transaction opened on it. Repositories accept either. */
export type DbClient = PrismaClient | Prisma.TransactionClient;
export type { PrismaClient };

export function createDb(url: string, poolMax: number): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: poolMax }) });
}

let shared: PrismaClient | undefined;

/** The process's one pool (N3: the service holds no other state). */
export function db(): PrismaClient {
  shared ??= createDb(config().DATABASE_URL, config().DATABASE_POOL_MAX);
  return shared;
}

export async function closeDb(): Promise<void> {
  await shared?.$disconnect();
  shared = undefined;
}
