import { describe, expect, it } from "vitest";
import { Contracts } from "../../src/lib/contracts.js";
import { ConflictError, NotFoundError, TooManyRequestsError } from "../../src/lib/errors.js";
import type { RequestContext } from "../../src/lib/request-context.js";
import { BaseTool, UNTRUSTED_NOTICE } from "../../src/mcp/base-tool.js";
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

const ok = async () => ({
  domains: [{ id: "urn:car:domain:architecture", name: "Architecture", description: "Architecture decisions", authorityCount: 1 }],
  page: { pageSize: 25, hasMore: false },
});

const errorOf = (result: { content: unknown[] }) => JSON.parse((result.content[0] as { text: string }).text);

describe("BaseTool", () => {
  it("describes itself as the contract does, with the specification schemas it uses embedded", () => {
    const definition = new ListDomainsTool(ok).definition() as unknown as { inputSchema: Record<string, unknown>; outputSchema: Record<string, unknown> };
    const contract = Contracts.instance().tool("ca_list_domains");
    expect(definition).toMatchObject({ name: contract.name, description: contract.description, annotations: contract.annotations, _meta: contract._meta });
    expect(definition.inputSchema.type).toBe("object");
    expect(Object.keys(definition.inputSchema.$defs as object)).toEqual(["0.10-authority-discovery-request"]);
    expect(Object.keys(definition.outputSchema.$defs as object)).toEqual(["0.10-authority-discovery-response", "0.10-cad"]);
  });

  it("returns structured content, with the untrusted-data notice in the text", async () => {
    const result = await new ListDomainsTool(ok).call(contextFor(), {});
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual(await ok());
    const text = (result.content[0] as { text: string }).text;
    expect(text.startsWith(UNTRUSTED_NOTICE)).toBe(true);
  });

  it("passes the checked input to the tool", async () => {
    const tool = new ListDomainsTool(ok);
    await tool.call(contextFor(), { page: { pageSize: 5 } });
    expect(tool.received).toEqual({ page: { pageSize: 5 } });
  });

  it("answers input outside the schema with an error result, without running", async () => {
    const tool = new ListDomainsTool(ok);
    const result = await tool.call(contextFor(), { page: { pageSize: 0 } });
    expect(result.isError).toBe(true);
    expect(tool.received).toBeUndefined();
    expect(errorOf(result)).toMatchObject({ code: "invalid-request", retryable: false, details: ["/page/pageSize: must be >= 1"] });
  });

  it("never returns output that breaks the contract", async () => {
    const result = await new ListDomainsTool(async () => ({ domains: "wrong" })).call(contextFor(), {});
    expect(result.isError).toBe(true);
    expect(errorOf(result)).toMatchObject({ code: "internal-error" });
  });

  it("reports a service's refusal as the CAR error object, with the request's correlation id", async () => {
    const result = await new ListDomainsTool(async () => {
      throw new ConflictError("Busy");
    }).call(contextFor(), {});
    const error = errorOf(result);
    expect(error).toEqual({ code: "registration-conflict", message: "Busy", retryable: false, correlationId: contextFor().requestId });
    expect(Contracts.instance().specValidator("https://contextauthorityregistry.org/schemas/car/0.10/error.schema.json")(error).ok).toBe(true);
  });

  it("names an unknown authority authority-not-found and a rate limit a retryable unavailability", async () => {
    const fail = (error: Error) => new ListDomainsTool(async () => { throw error; }).call(contextFor(), {});
    expect(errorOf(await fail(new NotFoundError()))).toMatchObject({ code: "authority-not-found", retryable: false });
    expect(errorOf(await fail(new TooManyRequestsError(5)))).toMatchObject({ code: "registry-unavailable", retryable: true });
  });

  it("hides unexpected failures", async () => {
    const result = await new ListDomainsTool(async () => {
      throw new Error("database password is hunter2");
    }).call(contextFor(), {});
    const text = (result.content[0] as { text: string }).text;
    expect(text).not.toContain("hunter2");
    expect(JSON.parse(text)).toMatchObject({ code: "internal-error", message: "The registry could not complete the request." });
  });
});
