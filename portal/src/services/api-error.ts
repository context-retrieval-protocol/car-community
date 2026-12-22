import type { components } from "@/generated/contract";

export type Problem = components["schemas"]["Problem"];

/** A request the registry refused or could not answer, carrying its RFC 9457 problem. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Partial<Problem>,
  ) {
    super(problem.title ?? `The registry answered ${status}.`);
    this.name = "ApiError";
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  /** A retry can help: the network, the registry itself, or a rate limit. Never for 4xx refusals. */
  get isTransient(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }

  static network(cause: unknown): ApiError {
    const error = new ApiError(0, { title: "The registry could not be reached.", detail: "Check your connection and try again." });
    error.cause = cause;
    return error;
  }
}
