import { BaseRepository } from "./base.repository.js";

export class RateLimitRepository extends BaseRepository {
  /** Removes counters whose window has ended. Returns how many were removed. */
  async pruneExpired(now: Date = new Date()): Promise<number> {
    const { count } = await this.client.rateLimit.deleteMany({ where: { expire: { lt: BigInt(now.getTime()) } } });
    return count;
  }
}
