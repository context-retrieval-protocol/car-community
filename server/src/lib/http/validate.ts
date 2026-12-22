import type { RequestHandler } from "express";
import type { Contracts, Operation, ValidationIssue } from "../contracts.js";
import { BadRequestError, type CheckResult } from "../errors.js";

/** The checked input of a contract operation, as controllers read it. */
export interface ValidatedRequest {
  params: Record<string, unknown>;
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  body: unknown;
}

function toChecks(issues: ValidationIssue[]): CheckResult[] {
  return issues.map((i) => ({ check: "schema", passed: false, path: i.path, message: i.message }));
}

/**
 * Checks path, query, header and body against the operation's schemas in contracts/car-openapi.yaml and stores the
 * result on req.validated. Nothing is checked twice: no area writes its own request schema.
 */
export function validate(operation: Operation, contracts: Contracts): RequestHandler {
  const { operationId } = operation;
  const params = contracts.parameterValidator(operationId, "path");
  const query = contracts.parameterValidator(operationId, "query");
  const headers = contracts.parameterValidator(operationId, "header");
  const body = operation.requestBody ? contracts.bodyValidator(operationId) : undefined;
  const bodyRequired = operation.requestBody?.required ?? false;

  return (req, _res, next) => {
    const issues: ValidationIssue[] = [];
    // Copies: validators fill in defaults and coerce, and Express's own objects stay untouched.
    const checkedParams = params({ ...req.params });
    const checkedQuery = query({ ...(req.query as Record<string, unknown>) });
    const headerValues = Object.fromEntries(
      operation.parameters.filter((p) => p.in === "header").map((p) => [p.name.toLowerCase(), req.get(p.name)]).filter(([, v]) => v !== undefined),
    );
    const checkedHeaders = headers(headerValues);
    for (const result of [checkedParams, checkedQuery, checkedHeaders]) if (!result.ok) issues.push(...result.issues);

    let checkedBody: unknown = undefined;
    // Express 5 leaves req.body undefined when no body was parsed.
    const hasBody = req.body !== undefined;
    if (body && hasBody) {
      const result = body(req.body);
      if (result.ok) checkedBody = result.value;
      else issues.push(...result.issues);
    } else if (body && bodyRequired) {
      issues.push({ path: "/body", message: "is required" });
    }

    if (issues.length) return next(new BadRequestError("The request does not match the API contract.", toChecks(issues)));
    req.validated = {
      params: checkedParams.ok ? checkedParams.value : {},
      query: checkedQuery.ok ? checkedQuery.value : {},
      headers: checkedHeaders.ok ? checkedHeaders.value : {},
      body: checkedBody,
    };
    next();
  };
}
