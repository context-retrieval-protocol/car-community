/**
 * Environment for tests. Integration tests use the car_test database of docker/docker-compose.yml unless
 * TEST_DATABASE_URL and TEST_DATABASE_MIGRATION_URL point elsewhere.
 */
export const TEST_ENV: Record<string, string> = {
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://car_service:car_service@localhost:55432/car_test",
  DATABASE_MIGRATION_URL: process.env.TEST_DATABASE_MIGRATION_URL ?? "postgresql://car:car@localhost:55432/car_test",
  PORTAL_DIST: "./no-portal-in-tests",
  RUN_JOBS_IN_PROCESS: "false",
};
