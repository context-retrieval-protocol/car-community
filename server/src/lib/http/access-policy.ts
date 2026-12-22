import type { RequestContext } from "../request-context.js";

/**
 * Decides whether an anonymous caller may use an operation the contract opens to anonymous callers. The answer
 * depends on the registry's anonymous-discovery setting, which the settings service owns.
 */
export interface AccessPolicy {
  anonymousDiscoveryAllowed(ctx: RequestContext): Promise<boolean>;
}
