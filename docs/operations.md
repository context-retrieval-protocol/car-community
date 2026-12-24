# Operations

How to back up and restore a registry, and how to check that it meets its performance target. Installing and configuring it is in [deployment.md](deployment.md).

## What to back up

Everything the registry keeps is in its PostgreSQL database: authorities and their versions, drafts, namespaces, verifications, settings, the audit log and the job worker's queue (schema `graphile_worker`). The container holds no state. Back up the database and the configuration (the environment variables in [configuration.md](configuration.md)); nothing else is needed.

## Backups

The recovery target (N4 in the [implementation specification](specification/implementation-specification.md)) is to lose at most 5 minutes of data and to restore within an hour.

- **To lose at most 5 minutes**, use PostgreSQL's continuous archiving (a base backup plus archived WAL, with `archive_timeout` of 300 seconds or less), or a managed database's point-in-time recovery. A nightly dump alone can lose a day.
- **Also take a logical dump**, nightly, as the owner of the database. It restores into any PostgreSQL 17 server and is what the rehearsal below uses:

  ```bash
  pg_dump -h <host> -U <owner> -d <database> -Fc -f car-$(date +%F).dump
  ```

Keep the dumps somewhere other than the database host. The audit log is in them: keep them at least as long as the audit retention setting (7 years by default).

## Restoring

1. Make sure the roles exist on the target server. Roles belong to the server, not the database, so a dump does not carry them. Create `car_app` and the service's login role as [deployment.md](deployment.md#database) describes, or copy them with `pg_dumpall --roles-only`.
2. Create an empty database owned by the same owner, and restore into it:

   ```bash
   createdb -h <host> -U <owner> -O <owner> <database>
   pg_restore -h <host> -U <owner> -d <database> --exit-on-error car-<date>.dump
   ```

   The restore brings back the tables, the grants to `car_app` (including the audit log's add-and-read-only rights and the audit pruning function), the migration history and the job queue.
3. Point `DATABASE_URL` (and `DATABASE_MIGRATION_URL`) at the restored database and start the registry. Do not run the migrations first: the next release runs them as usual.
4. Check it:
   - `/readyz` answers 200 with `database` and `jobs` both `ok`.
   - The counts of `authorities`, `authority_versions` and `audit_events` match the source.
   - A lookup of a known authority and a text search answer.
   - The [smoke test](deployment.md#smoke-test) passes.

For a point-in-time recovery, restore the base backup and replay WAL to the chosen time as the PostgreSQL documentation describes, then continue from step 3.

## Restore rehearsal

Rehearse a restore every quarter (N4), on a copy, never over the live database. Record each rehearsal here.

| Date | Source | Size | Dump | Restore | Checks |
|---|---|---|---|---|---|
| 2026-12-24 | Local load database: 10,000 authorities, 10,000 versions, 10,005 audit events | 1.9 MB (custom format) | 0.6 s | 2.6 s | Counts equal in source and copy; 7 migrations recorded; grants to `car_app` present, including the pruning function; registry started on the copy, `/readyz` 200 with jobs running; lookup and text search answered; a 20-second load run at 50 requests a second met N1 |

## Load test

N1: discovery answers within 300 ms and a single lookup within 100 ms at the 95th percentile, with 10,000 authorities and 50 requests a second. Two scripts in `server/tests/load` check it. Run them on your own machine or a copy of the database, never against a registry other people use.

1. Create an empty database whose name ends in `_load` (the seed script refuses any other name) and run the migrations against it.
2. Fill it with 10,000 published authorities, all public, and turn anonymous discovery on and endpoint checks off:

   ```bash
   cd server
   npx tsx --env-file=<load env file> tests/load/seed-load.ts
   ```

   The authorities sit five to a namespace, each with a different domain, so none overlap. `COUNT` changes the number.
3. Start the built registry against that database with `TRUST_PROXY=1` (the load script spreads requests over many forwarded addresses, so the rate limits apply per caller as they would in use).
4. Run the load:

   ```bash
   BASE_URL=http://localhost:<port> npx tsx tests/load/run-load.ts
   ```

   It sends `RATE` requests a second (default 50) for `DURATION` seconds (default 60), whether or not earlier ones have answered. Half are discovery calls (a text search or a domain filter, 25 to a page), half are single lookups. It prints each kind's p50, p95 and p99 and exits with 1 if either target is missed.

Last run, 2026-12-24, on a development machine with PostgreSQL 17 in Docker: 3,000 requests in 60 s, none failed; discovery p95 47 ms, lookup p95 9.5 ms. Without the text search's materialized match step (in `AuthorityRepository`), a text search alone took about 570 ms and the same run missed both targets.
