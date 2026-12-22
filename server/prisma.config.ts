import "dotenv/config";
import { defineConfig } from "prisma/config";

// Migrations run as the database owner (DATABASE_MIGRATION_URL); the service connects as the
// restricted application role (DATABASE_URL). See docs/configuration.md.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL ?? "",
    // Development only: an empty database Prisma uses to check that migrations match the schema.
    ...(process.env.SHADOW_DATABASE_URL ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL } : {}),
  },
});
