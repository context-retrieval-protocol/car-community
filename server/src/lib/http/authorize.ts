import type { RequestHandler } from "express";
import type { Role } from "../caller.js";
import { ForbiddenError, UnauthorizedError } from "../errors.js";
import type { AccessPolicy } from "./access-policy.js";

/** Who may call something: a contract operation, or an interface such as MCP that shares one's rule. */
export interface AccessRequirement {
  minimumRole: Role;
  /** True when callers without the role may call it while anonymous discovery is on. */
  allowsAnonymous: boolean;
}

/**
 * Enforces the minimum role as the contract states it (its OAuth scope). Where the contract also opens a call to
 * callers without a role, they pass only while the registry's anonymous-discovery setting is on; what each caller
 * may then see is decided by the services (F17).
 */
export function authorize(requirement: AccessRequirement, policy: AccessPolicy): RequestHandler {
  return async (req, _res, next) => {
    const { caller } = req.context;
    if (caller.hasRole(requirement.minimumRole)) return next();
    if (requirement.allowsAnonymous && (await policy.anonymousDiscoveryAllowed(req.context))) return next();
    if (caller.isAnonymous) return next(new UnauthorizedError());
    next(new ForbiddenError(`This operation needs the ${requirement.minimumRole} role.`, "role-required"));
  };
}
