import type { RequestHandler } from "express";
import type { RateLimiter } from "../../services/rate-limit/rate-limiter.js";

/** Applies the per-caller limits (N8) and reports them in RateLimit-* headers. */
export function rateLimit(limiter: RateLimiter): RequestHandler {
  return async (req, res, next) => {
    try {
      const state = await limiter.consume(req.context.caller, req.ip ?? "unknown");
      res.set({
        "RateLimit-Limit": String(state.limit),
        "RateLimit-Remaining": String(state.remaining),
        "RateLimit-Reset": String(state.resetSeconds),
      });
      next();
    } catch (error) {
      next(error);
    }
  };
}
