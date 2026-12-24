import type { Role } from "../../lib/caller.js";
import type { OperationStatus, RegistrationStatus } from "../../repositories/authority.repository.js";

/**
 * Who may move an authority from one registration status to another (F15, CAR 14.5). Publishers of its namespace
 * deprecate, reinstate and withdraw; suspending, and lifting a suspension, is the registry operator's, so
 * administrators only (decision 20). Withdrawal is permanent: nothing leaves withdrawn. pending is the registry's own
 * state before a first approval and is never chosen here.
 */
export const TRANSITIONS: Record<RegistrationStatus, Partial<Record<RegistrationStatus, Role>>> = {
  pending: { active: "administrator", withdrawn: "administrator" },
  active: { deprecated: "publisher", withdrawn: "publisher", suspended: "administrator" },
  deprecated: { active: "publisher", withdrawn: "publisher", suspended: "administrator" },
  suspended: { active: "administrator", deprecated: "administrator", withdrawn: "administrator" },
  withdrawn: {},
};

/** Who may change the other fields of an authority that keeps its status: its publishers, unless the operator holds it. */
export const STAY: Record<RegistrationStatus, Role | undefined> = {
  pending: "administrator",
  active: "publisher",
  deprecated: "publisher",
  suspended: "administrator",
  withdrawn: undefined,
};

/** Statuses that take a reason, shown to agents and people. */
export const NEEDS_REASON: RegistrationStatus[] = ["suspended", "withdrawn"];

/** Statuses that may name a replacement; only deprecated plans a withdrawal date. */
export const MAY_NAME_REPLACEMENT: RegistrationStatus[] = ["deprecated", "withdrawn"];

/** A withdrawn authority is never available: its endpoints are removed. */
export const WITHDRAWN_OPERATION: OperationStatus = "unavailable";
