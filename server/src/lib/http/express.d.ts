import type { RequestContext } from "../request-context.js";
import type { ValidatedRequest } from "./validate.js";

declare global {
  namespace Express {
    interface Request {
      /** Set by the context middleware on every request. */
      context: RequestContext;
      /** Set by validate() on contract operations: the checked, coerced and defaulted input. */
      validated?: ValidatedRequest;
    }
  }
}

export {};
