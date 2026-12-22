import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { Caller, ROLES, type Role } from "../../src/lib/caller.js";
import { Contracts, contractsDir, type Operation } from "../../src/lib/contracts.js";
import { authorize } from "../../src/lib/http/authorize.js";
import { problemHandler } from "../../src/lib/http/problem-handler.js";
import { silentLog, signedIn } from "../support/fixtures.js";

/**
 * Every contract operation, for every role: allowed exactly when the caller holds the operation's minimum role or a
 * higher one (plan step 6). The minimum role is read twice from the contract, from its security scope and from the
 * "Minimum role" its description states, and the two must agree.
 */
const operations = Contracts.instance().allOperations();
const described = describedMinimumRoles();

type Who = Role | "anonymous" | "signed in, no role";
const CALLERS: Who[] = ["anonymous", "signed in, no role", ...ROLES];

function callerFor(who: Who): Caller {
  if (who === "anonymous") return Caller.anonymous();
  return signedIn(who === "signed in, no role" ? undefined : who);
}

function appFor(op: Operation, who: Who, anonymousDiscovery: boolean) {
  const app = express();
  app.use((req, _res, next) => {
    req.context = { requestId: "matrix", caller: callerFor(who), log: silentLog };
    next();
  });
  app.all(/.*/, authorize(op, { anonymousDiscoveryAllowed: async () => anonymousDiscovery }), (_req, res) => {
    res.status(204).end();
  });
  app.use(problemHandler());
  return app;
}

const RANK: Record<Role, number> = { reader: 1, publisher: 2, reviewer: 3, administrator: 4 };

function expected(op: Operation, who: Who, anonymousDiscovery: boolean): 204 | 401 | 403 {
  const role = who === "anonymous" || who === "signed in, no role" ? undefined : who;
  if (role && RANK[role] >= RANK[op.minimumRole]) return 204;
  if (op.allowsAnonymous && anonymousDiscovery) return 204;
  return who === "anonymous" ? 401 : 403;
}

describe("Role checks for every contract operation", () => {
  it("covers every operation in the contract", () => {
    expect(operations.map((o) => o.operationId).sort()).toEqual([...described.keys()].sort());
  });

  it.each(operations.map((op) => [op.operationId, op] as const))("%s: the security scope and the description agree", (id, op) => {
    expect(op.minimumRole).toBe(described.get(id));
  });

  const cases = operations.flatMap((op) =>
    [false, true].flatMap((anon) => CALLERS.map((who) => [op.operationId, who, anon ? "on" : "off", op, anon] as const)),
  );
  it.each(cases)("%s as %s, anonymous discovery %s", async (_id, who, _label, op, anon) => {
    const res = await request(appFor(op, who, anon)).get("/");
    expect(res.status).toBe(expected(op, who, anon));
  });
});

/** operationId -> the role its description names in "Minimum role: <role>". */
function describedMinimumRoles(): Map<string, Role> {
  const doc = parse(readFileSync(resolve(contractsDir(), "car-openapi.yaml"), "utf8")) as {
    paths: Record<string, Record<string, { operationId?: string; description?: string }>>;
  };
  const roles = new Map<string, Role>();
  for (const item of Object.values(doc.paths)) {
    for (const op of Object.values(item)) {
      if (!op?.operationId) continue;
      const match = /Minimum role: (reader|publisher|reviewer|administrator)/.exec(op.description ?? "");
      if (!match) throw new Error(`${op.operationId} states no minimum role`);
      roles.set(op.operationId, match[1] as Role);
    }
  }
  return roles;
}
