import { describe, expect, it } from "vitest";
import {
  BadRequestError,
  ChecksFailedError,
  InternalError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
} from "../../src/lib/errors.js";
import { Contracts } from "../../src/lib/contracts.js";

const problemSchema = Contracts.instance().schemaValidator("Problem");

describe("RegistryError", () => {
  it("renders RFC 9457 problems that match the contract's Problem schema", () => {
    const errors = [
      new BadRequestError("Bad limit", [{ check: "schema", passed: false, path: "/query/limit", message: "must be >= 1" }]),
      new UnauthorizedError(),
      new NotFoundError(),
      new ChecksFailedError([{ check: "endpoint", passed: false, path: "/mcpEndpoints/0", message: "did not answer" }]),
      new TooManyRequestsError(30),
      new InternalError(),
    ];
    for (const error of errors) expect(problemSchema(error.toProblem()).ok).toBe(true);
  });

  it("carries status, title, code and errors", () => {
    const problem = new BadRequestError("Bad limit", [{ check: "schema", passed: false, path: "/query/limit" }]).toProblem();
    expect(problem).toEqual({
      type: "https://contextretrievalprotocol.io/car/problems/invalid-request",
      title: "Invalid request",
      status: 400,
      code: "invalid-request",
      detail: "Bad limit",
      errors: [{ check: "schema", passed: false, path: "/query/limit" }],
    });
  });

  it("names the headers the response needs", () => {
    expect(new TooManyRequestsError(30).headers).toEqual({ "Retry-After": "30" });
    expect(new UnauthorizedError().headers).toEqual({ "WWW-Authenticate": "Bearer" });
  });

  it("never describes an internal failure", () => {
    expect(new InternalError().toProblem().detail).toBe("The registry could not complete the request.");
  });
});
