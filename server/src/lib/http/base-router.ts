import { Router, type RequestHandler } from "express";
import type { Contracts } from "../contracts.js";
import type { AccessPolicy } from "./access-policy.js";
import { authorize } from "./authorize.js";
import { validate } from "./validate.js";

export interface RouterDependencies {
  contracts: Contracts;
  accessPolicy: AccessPolicy;
}

/**
 * Routers mount contract operations by operationId. The method, path, minimum role and request schemas all come from
 * contracts/car-openapi.yaml, so a router only says which controller action answers which operation.
 */
export abstract class BaseRouter {
  readonly router: Router = Router();
  /** The operations this router answers, for the check that every contract operation is mounted. */
  readonly operations: string[] = [];

  protected constructor(private readonly deps: RouterDependencies) {}

  protected operation(operationId: string, action: RequestHandler): this {
    const op = this.deps.contracts.operation(operationId);
    this.router[op.method](op.expressPath, authorize(op, this.deps.accessPolicy), validate(op, this.deps.contracts), action);
    this.operations.push(operationId);
    return this;
  }
}
