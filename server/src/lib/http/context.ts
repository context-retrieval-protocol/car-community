import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { Caller } from "../caller.js";
import { logger } from "../logger.js";

const REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Gives every request its RequestContext: a request id (the caller's X-Request-Id when well formed, else a new one,
 * echoed back) and an anonymous caller. Sign-in (plan step 6) replaces the caller after this runs.
 */
export function requestContext(): RequestHandler {
  const log = logger("http");
  return (req, res, next) => {
    const given = req.get("x-request-id");
    const requestId = given && REQUEST_ID.test(given) ? given : randomUUID();
    res.setHeader("X-Request-Id", requestId);
    req.context = { requestId, caller: Caller.anonymous(), log: log.child({ requestId }) };
    next();
  };
}
