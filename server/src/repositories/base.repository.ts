import type { DbClient } from "../lib/db.js";

/**
 * Repositories hold every query. A repository is bound to the database or to an open transaction; services call
 * in(tx) to run a repository's queries inside their transaction.
 */
export abstract class BaseRepository {
  constructor(protected readonly client: DbClient) {}

  /** The same repository, bound to the given transaction. */
  in(tx: DbClient): this {
    const Kind = this.constructor as new (client: DbClient) => this;
    return new Kind(tx);
  }

  /** Rows to fetch for a page: one more than asked, to learn whether more exist (see toPage). */
  protected static fetchSize(limit: number): number {
    return limit + 1;
  }
}
