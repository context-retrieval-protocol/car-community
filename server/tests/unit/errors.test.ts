import { describe, expect, it } from "vitest";
import {
  BadRequestError,
  ChecksFailedError,
  ConflictError,
  ForbiddenError,
  InternalError,
  NotFoundError,
  PreconditionFailedError,
  TooManyRequestsError,
  UnauthorizedError,
} from "../../src/lib/errors.js";
import { Contracts } from "../../src/lib/contracts.js";

const problemSchema = Contracts.instance().schemaValidator("Problem");

const carErrorSchema = Contracts.instance().specValidator("https://contextauthorityregistry.org/schemas/car/0.10/error.schema.json");

describe("CAR error codes (CAR 13.9.6)", () => {
  it.each([
    [new BadRequestError("x"), "invalid-request", false],
    [new UnauthorizedError(), "publisher-unauthorized", false],
    [new ForbiddenError("x"), "publisher-unauthorized", false],
    [new NotFoundError(), "authority-not-found", false],
    [new ConflictError("x"), "registration-conflict", false],
    [new PreconditionFailedError(), "version-conflict", false],
    [new ChecksFailedError([{ check: "schema", passed: false }]), "invalid-cad", false],
    [new TooManyRequestsError(5), "registry-unavailable", true],
    [new InternalError(), "internal-error", false],
  ] as const)("%s is %s", (error, code, retryable) => {
    const carError = error.toCarError("req-1");
    expect(carError).toMatchObject({ code, retryable, correlationId: "req-1" });
    expect(carErrorSchema(carError).ok).toBe(true);
    expect(error.toProblem("req-1")).toMatchObject({ carCode: code, retryable, correlationId: "req-1" });
  });

  it("gives each failed check one detail line", () => {
    const error = new ChecksFailedError([
      { check: "schema", passed: false, path: "/cad/scope", message: "must have required property 'resourceTypeIds'" },
      { check: "endpoint", passed: false },
    ]);
    expect(error.toCarError().details).toEqual(["/cad/scope: must have required property 'resourceTypeIds'", "endpoint"]);
  });
});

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
      carCode: "invalid-request",
      retryable: false,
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
