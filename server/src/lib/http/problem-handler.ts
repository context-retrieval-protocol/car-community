import type { ErrorRequestHandler, RequestHandler } from "express";
import { BadRequestError, InternalError, NotFoundError, RegistryError } from "../errors.js";

/** Errors raised by Express's own body parser carry a type and a status. */
interface ParserError {
  type?: string;
  status?: number;
}

function toRegistryError(error: unknown): RegistryError | undefined {
  if (error instanceof RegistryError) return error;
  const parser = error as ParserError;
  if (parser?.type === "entity.parse.failed") return new BadRequestError("The body is not valid JSON.", undefined, "invalid-json");
  if (parser?.type === "entity.too.large") return new BadRequestError("The body is larger than the registry accepts.", undefined, "too-large");
  if (parser?.type === "encoding.unsupported" || parser?.type === "charset.unsupported") {
    return new BadRequestError("The body's encoding is not supported.", undefined, "unsupported-encoding");
  }
  return undefined;
}

/** Sends every failure as application/problem+json (RFC 9457). Unexpected errors are logged and never described. */
export function problemHandler(): ErrorRequestHandler {
  return (error, req, res, _next) => {
    let known = toRegistryError(error);
    if (!known) {
      req.context?.log.error({ err: error }, "Unhandled error");
      known = new InternalError();
    }
    res
      .status(known.status)
      .set(known.headers)
      .type("application/problem+json")
      .send(JSON.stringify(known.toProblem()));
  };
}

/** Answers paths no router claimed with a 404 problem. */
export function notFoundHandler(): RequestHandler {
  return (_req, _res, next) => next(new NotFoundError());
}
