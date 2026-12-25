import type { Request, RequestHandler, Response } from "express";
import type { RequestContext } from "../request-context.js";
import { Reply } from "./reply.js";
import type { ValidatedRequest } from "./validate.js";

const NOTHING_VALIDATED: ValidatedRequest = Object.freeze({ params: {}, query: {}, headers: {}, body: undefined });

export type Action<R> = (ctx: RequestContext, input: ValidatedRequest, req: Request) => Promise<R | Reply>;

/**
 * Controllers are thin: each action reads the checked input, calls one service method and returns its result. Rules
 * live in services; status codes for failures come from the errors services throw.
 */
export abstract class BaseController<TService> {
  protected constructor(protected readonly service: TService) {}

  /** Wraps an action as an Express handler that sends its result, or passes its error to the problem handler. */
  protected action<R>(run: Action<R>): RequestHandler {
    return async (req, res, next) => {
      try {
        const result = await run(req.context, req.validated ?? NOTHING_VALIDATED, req);
        send(res, result instanceof Reply ? result : Reply.ok(result));
      } catch (error) {
        next(error);
      }
    };
  }
}

/** Where the registry is served from, set by the application for each request: "" at a host's root. */
export function basePathOf(res: Response): string {
  const path: unknown = res.locals.basePath;
  return typeof path === "string" ? path : "";
}

function send(res: Response, reply: Reply): void {
  const headers = { ...reply.headers };
  // Controllers name created resources from the registry's root; a registry served under a path names them under it.
  const location = headers.Location;
  if (location?.startsWith("/") && !location.startsWith("//")) headers.Location = basePathOf(res) + location;
  res.status(reply.status).set(headers);
  if (reply.body === undefined) {
    res.end();
  } else if (reply.contentType) {
    res.type(reply.contentType).send(reply.body);
  } else {
    res.json(reply.body);
  }
}
