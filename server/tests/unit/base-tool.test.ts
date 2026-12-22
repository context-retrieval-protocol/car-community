import { describe, expect, it } from "vitest";
import { Contracts } from "../../src/lib/contracts.js";
import { BadRequestError, ConflictError, InternalError, NotFoundError, TooManyRequestsError } from "../../src/lib/errors.js";
import type { RequestContext } from "../../src/lib/request-context.js";
import { BaseTool, toolErrorCode, UNTRUSTED_NOTICE } from "../../src/mcp/base-tool.js";
import { contextFor } from "../support/fixtures.js";

type Output = Record<string, unknown>;

/** A ca_list_domains stand-in whose answer each test chooses. */
class ListDomainsTool extends BaseTool<Record<string, unknown>, Output> {
  readonly name = "ca_list_domains";
  received: Record<string, unknown> | undefined;
  constructor(private readonly answer: (input: Record<string, unknown>) => Promise<Output>) {
    super(Contracts.instance());
  }
  protected async run(_ctx: RequestContext, input: Record<string, unknown>): Promise<Output> {
    this.received = input;
    return this.answer(input);
  }
}

const ok = async () => ({ items: [{ id: "architecture", name: "Architecture", authorityCount: 1 }], completeness: "complete" });

describe("BaseTool", () => {
  it("describes itself exactly as the contract does", () => {
    const tool = new ListDomainsTool(ok);
    expect(tool.definition()).toBe(Contracts.instance().tool("ca_list_domains"));
  });

  it("returns structured content, with the untrusted-data notice in the text", async () => {
    const result = await new ListDomainsTool(ok).call(contextFor(), {});
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual(await ok());
    const text = (result.content[0] as { text: string }).text;
    expect(text.startsWith(UNTRUSTED_NOTICE)).toBe(true);
  });

  it("fills input defaults before running", async () => {
    const tool = new ListDomainsTool(ok);
    await tool.call(contextFor(), {});
    expect(tool.received).toMatchObject({ limit: 25 });
  });

  it("answers input outside the schema with an error result, without running", async () => {
    const tool = new ListDomainsTool(ok);
    const result = await tool.call(contextFor(), { limit: 0 });
    expect(result.isError).toBe(true);
    expect(tool.received).toBeUndefined();
    expect(JSON.parse((result.content[0] as { text: string }).text)).toMatchObject({ status: 400, code: "invalid_request" });
  });

  it("never returns output that breaks the contract", async () => {
    const result = await new ListDomainsTool(async () => ({ items: "wrong" })).call(contextFor(), {});
    expect(result.isError).toBe(true);
    expect(JSON.parse((result.content[0] as { text: string }).text)).toMatchObject({ status: 500 });
  });

  it("reports a service's refusal as a problem", async () => {
    const result = await new ListDomainsTool(async () => {
      throw new ConflictError("Busy");
    }).call(contextFor(), {});
    expect(JSON.parse((result.content[0] as { text: string }).text)).toMatchObject({ status: 409, detail: "Busy" });
  });

  it("hides unexpected failures", async () => {
    const result = await new ListDomainsTool(async () => {
      throw new Error("database password is hunter2");
    }).call(contextFor(), {});
    const text = (result.content[0] as { text: string }).text;
    expect(text).not.toContain("hunter2");
    expect(JSON.parse(text)).toMatchObject({ status: 500, code: "discovery_failed" });
  });
});

describe("toolErrorCode", () => {
  it("uses the two codes the API specification names, and the problem code otherwise", () => {
    expect(toolErrorCode(new NotFoundError())).toBe("authority_not_found");
    expect(toolErrorCode(new InternalError())).toBe("discovery_failed");
    expect(toolErrorCode(new BadRequestError("x"))).toBe("invalid_request");
    expect(toolErrorCode(new TooManyRequestsError(5))).toBe("too_many_requests");
  });
});
