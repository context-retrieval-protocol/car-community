import type pg from "pg";
import { RateLimiterMemory, RateLimiterPostgres, RateLimiterRes, type RateLimiterAbstract } from "rate-limiter-flexible";
import type { Caller } from "../../lib/caller.js";
import { TooManyRequestsError } from "../../lib/errors.js";

/** N8: requests a minute for each caller. */
export const RATE_LIMITS = { anonymous: 60, signedIn: 600 } as const;
const WINDOW_SECONDS = 60;

export interface RateLimitState {
  limit: number;
  remaining: number;
  /** Seconds until the window starts again. */
  resetSeconds: number;
}

/**
 * Counts requests per caller in a one-minute window shared by every instance (the rate_limits table). If the
 * database cannot be reached, each instance falls back to counting on its own rather than refusing every request.
 */
export class RateLimiter {
  private readonly anonymous: RateLimiterAbstract;
  private readonly signedIn: RateLimiterAbstract;

  constructor(pool?: pg.Pool) {
    const make = (points: number, keyPrefix: string): RateLimiterAbstract => {
      const memory = new RateLimiterMemory({ points, duration: WINDOW_SECONDS, keyPrefix });
      if (!pool) return memory;
      return new RateLimiterPostgres({
        storeClient: pool,
        tableName: "rate_limits",
        tableCreated: true,
        points,
        duration: WINDOW_SECONDS,
        keyPrefix,
        insuranceLimiter: memory,
      });
    };
    this.anonymous = make(RATE_LIMITS.anonymous, "anon");
    this.signedIn = make(RATE_LIMITS.signedIn, "user");
  }

  /** Counts one request. Throws TooManyRequestsError when the caller is over the limit. */
  async consume(caller: Caller, address: string): Promise<RateLimitState> {
    const [limiter, limit, key] = caller.isAnonymous
      ? [this.anonymous, RATE_LIMITS.anonymous, address]
      : [this.signedIn, RATE_LIMITS.signedIn, caller.actor];
    try {
      const res = await limiter.consume(key);
      return { limit, remaining: res.remainingPoints, resetSeconds: Math.ceil(res.msBeforeNext / 1000) };
    } catch (rejection) {
      if (rejection instanceof RateLimiterRes) throw new TooManyRequestsError(Math.max(1, Math.ceil(rejection.msBeforeNext / 1000)));
      throw rejection;
    }
  }
}
