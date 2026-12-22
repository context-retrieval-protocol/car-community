import type { RequestHandler } from "express";
import type { Operation } from "../contracts.js";
import { ForbiddenError, UnauthorizedError } from "../errors.js";
import type { AccessPolicy } from "./access-policy.js";

/**
 * Enforces the operation's minimum role as the contract states it (its OAuth scope). Where the contract also opens
 * an operation to callers without a role, they pass only while the registry's anonymous-discovery setting is on;
 * what each caller may then see is decided by the services (F17).
 */
export function authorize(operation: Operation, policy: AccessPolicy): RequestHandler {
  return async (req, _res, next) => {
    const { caller } = req.context;
    if (caller.hasRole(operation.minimumRole)) return next();
    if (operation.allowsAnonymous && (await policy.anonymousDiscoveryAllowed(req.context))) return next();
    if (caller.isAnonymous) return next(new UnauthorizedError());
    next(new ForbiddenError(`This operation needs the ${operation.minimumRole} role.`, "role-required"));
  };
}
