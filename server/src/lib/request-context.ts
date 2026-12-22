import type { Logger } from "pino";
import { Caller } from "./caller.js";

/** What every service method receives first: who is calling and how to log for this request. */
export interface RequestContext {
  readonly requestId: string;
  readonly caller: Caller;
  readonly log: Logger;
}

/** A context for work no person started, such as scheduled jobs and the seed import. */
export function systemContext(log: Logger, requestId = "system"): RequestContext {
  return { requestId, caller: Caller.anonymous(), log };
}
