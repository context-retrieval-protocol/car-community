/**
 * Every failure the registry reports is a RegistryError, sent as RFC 9457 problem details (the Problem schema in
 * contracts/car-openapi.yaml). Services throw these; nothing else decides status codes.
 */

/** One failed check, in the CheckResult shape the contract uses inside Problem.errors. */
export interface CheckResult {
  check: "schema" | "identifier" | "namespace" | "endpoint" | "selector";
  passed: boolean;
  path?: string;
  message?: string;
}

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  code?: string;
  errors?: CheckResult[];
}

const TYPE_BASE = "https://contextretrievalprotocol.io/car/problems/";

export abstract class RegistryError extends Error {
  abstract readonly status: number;
  abstract readonly title: string;
  /** Stable machine-readable reason, also the last part of the problem type. */
  readonly code: string;
  readonly errors?: CheckResult[];
  /** Response headers the error needs, such as Retry-After. */
  readonly headers: Record<string, string>;

  protected constructor(code: string, detail?: string, options: { errors?: CheckResult[]; headers?: Record<string, string> } = {}) {
    super(detail ?? code);
    this.name = new.target.name;
    this.code = code;
    this.errors = options.errors;
    this.headers = options.headers ?? {};
  }

  toProblem(): Problem {
    const problem: Problem = { type: TYPE_BASE + this.code, title: this.title, status: this.status, code: this.code };
    if (this.message && this.message !== this.code) problem.detail = this.message;
    if (this.errors?.length) problem.errors = this.errors;
    return problem;
  }
}

export class BadRequestError extends RegistryError {
  readonly status = 400;
  readonly title = "Invalid request";
  constructor(detail: string, errors?: CheckResult[], code = "invalid-request") {
    super(code, detail, { errors });
  }
}

export class UnauthorizedError extends RegistryError {
  readonly status = 401;
  readonly title = "Sign-in required";
  /** The RFC 6750 challenge: an invalid token is named as such, so a client knows to get a new one. */
  constructor(detail = "Sign in to use this operation.", code: "sign-in-required" | "invalid-token" = "sign-in-required") {
    super(code, detail, { headers: { "WWW-Authenticate": code === "invalid-token" ? 'Bearer error="invalid_token"' : "Bearer" } });
  }
}

export class ForbiddenError extends RegistryError {
  readonly status = 403;
  readonly title = "Role or namespace not allowed";
  constructor(detail: string, code = "forbidden") {
    super(code, detail);
  }
}

/** Also the answer for something that exists but is hidden from the caller (F17): the two are indistinguishable. */
export class NotFoundError extends RegistryError {
  readonly status = 404;
  readonly title = "Not found, or not visible to you";
  constructor(detail = "Nothing was found at this address.") {
    super("not-found", detail);
  }
}

export class ConflictError extends RegistryError {
  readonly status = 409;
  readonly title = "Conflicts with current state";
  constructor(detail: string, code = "conflict") {
    super(code, detail);
  }
}

export class PreconditionFailedError extends RegistryError {
  readonly status = 412;
  readonly title = "Changed since you read it";
  constructor(detail = "The record changed since you read it. Read it again and retry.") {
    super("changed-since-read", detail);
  }
}

export class ChecksFailedError extends RegistryError {
  readonly status = 422;
  readonly title = "One or more checks failed";
  constructor(errors: CheckResult[], detail = "One or more checks failed.") {
    super("checks-failed", detail, { errors });
  }
}

export class TooManyRequestsError extends RegistryError {
  readonly status = 429;
  readonly title = "Too many requests";
  constructor(retryAfterSeconds: number) {
    super("too-many-requests", `Try again in ${retryAfterSeconds} seconds.`, {
      headers: { "Retry-After": String(retryAfterSeconds) },
    });
  }
}

/** A failure the caller cannot fix. Its detail is logged, never sent. */
export class InternalError extends RegistryError {
  readonly status = 500;
  readonly title = "Internal error";
  constructor() {
    super("internal-error", "The registry could not complete the request.");
  }
}
