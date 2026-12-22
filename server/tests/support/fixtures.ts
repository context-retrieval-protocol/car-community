import { pino } from "pino";
import { Caller, type Role } from "../../src/lib/caller.js";
import type { RequestContext } from "../../src/lib/request-context.js";

export const silentLog = pino({ level: "silent" });

export function contextFor(caller: Caller = Caller.anonymous(), requestId = "test-request"): RequestContext {
  return { requestId, caller, log: silentLog };
}

export function signedIn(role: Role | undefined, options: { subject?: string; namespaces?: string[]; groups?: string[] } = {}): Caller {
  return Caller.signedIn(
    { subject: options.subject ?? `user-${role ?? "none"}`, groups: options.groups ?? [] },
    role ? [role] : [],
    options.namespaces ?? [],
  );
}
