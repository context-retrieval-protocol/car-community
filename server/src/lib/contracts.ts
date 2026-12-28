import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { parse as parseYaml } from "yaml";
import type { Role } from "./caller.js";

/**
 * The registry's contract files (contracts/), loaded once: the REST contract, the MCP tools and the CAR
 * specification's JSON Schemas they refer to (contracts/schemas). Routes, role guards, request checks, MCP tool checks
 * and contract tests all read them from here, so no schema or rule is written twice.
 */

const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => Ajv2020;

/** Where the contract files live: CONTRACTS_DIR, else the repository's contracts/ folder. */
export function contractsDir(): string {
  if (process.env.CONTRACTS_DIR) return resolve(process.env.CONTRACTS_DIR);
  // src/lib or dist/lib -> server -> repository root
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "contracts");
}

const OPENAPI_ID = "https://contextretrievalprotocol.io/car/openapi.json";
const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** The four OAuth scopes in the contract, each naming the lowest role an operation needs. */
const SCOPE_ROLES: Record<string, Role> = {
  "car.read": "reader",
  "car.publish": "publisher",
  "car.review": "reviewer",
  "car.admin": "administrator",
};

export type ParameterLocation = "path" | "query" | "header";

export interface OperationParameter {
  name: string;
  in: ParameterLocation;
  required: boolean;
  schema: object;
}

export interface Operation {
  operationId: string;
  method: HttpMethod;
  /** Path as the contract writes it: /v1/authorities/{authorityId} */
  path: string;
  /** Path as Express routes it: /v1/authorities/:authorityId */
  expressPath: string;
  /** Lowest role the operation needs. */
  minimumRole: Role;
  /** True when the contract also allows calls without sign-in (security: [{}]). */
  allowsAnonymous: boolean;
  parameters: OperationParameter[];
  requestBody?: { required: boolean; schema: object };
  /** Response schema by status code, for contract tests. */
  responses: Record<string, object | undefined>;
}

export interface ToolDefinition {
  name: string;
  title?: string;
  description: string;
  inputSchema: object;
  outputSchema: object;
  annotations?: Record<string, boolean>;
  _meta?: Record<string, unknown>;
}

/** The specification's schemas by file name, each with its own $id. */
type SchemaFiles = Map<string, { $id: string } & Record<string, unknown>>;

const SCHEMA_FILE_REF = /^\.\/schemas\/([^#]+)(#.*)?$/;

export interface ValidationIssue {
  /** JSON Pointer into the checked value, prefixed with its location (/query/limit). */
  path: string;
  message: string;
}

export type Validator<T = unknown> = (value: unknown) => { ok: true; value: T } | { ok: false; issues: ValidationIssue[] };

/**
 * Rewrites references so they resolve wherever the schema is compiled: a local "#/..." points into the registered
 * OpenAPI document, and "./schemas/<file>#..." into the specification's schema of that file, by its $id.
 */
function anchorRefs<T>(node: T, files: SchemaFiles): T {
  if (Array.isArray(node)) return node.map((n) => anchorRefs(n, files)) as T;
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      out[key] = key === "$ref" && typeof value === "string" ? resolveRef(value, files) : anchorRefs(value, files);
    }
    return out as T;
  }
  return node;
}

function resolveRef(ref: string, files: SchemaFiles): string {
  if (ref.startsWith("#/")) return OPENAPI_ID + ref;
  const file = SCHEMA_FILE_REF.exec(ref);
  if (!file) return ref;
  const schema = files.get(file[1] as string);
  if (!schema) throw new Error(`The contract refers to contracts/schemas/${file[1]}, which does not exist`);
  return schema.$id + (file[2] ?? "");
}

/** Every specification schema a schema refers to, directly or through another, by $id. */
function referencedSchemas(node: unknown, byId: Map<string, Record<string, unknown>>, found = new Map<string, Record<string, unknown>>()) {
  if (Array.isArray(node)) node.forEach((n) => referencedSchemas(n, byId, found));
  else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string") {
        const id = value.split("#")[0] as string;
        const schema = byId.get(id);
        if (schema && !found.has(id)) {
          found.set(id, schema);
          referencedSchemas(schema, byId, found);
        }
      } else referencedSchemas(value, byId, found);
    }
  }
  return found;
}

function issuesOf(errors: ErrorObject[] | null | undefined, prefix: string): ValidationIssue[] {
  return (errors ?? []).map((e) => {
    const missing = e.keyword === "required" ? `/${(e.params as { missingProperty: string }).missingProperty}` : "";
    const extra = e.keyword === "additionalProperties" ? `/${(e.params as { additionalProperty: string }).additionalProperty}` : "";
    return { path: `${prefix}${e.instancePath}${missing}${extra}`, message: e.message ?? "is not valid" };
  });
}

function wrap<T>(fn: ValidateFunction, prefix = ""): Validator<T> {
  return (value) => (fn(value) ? { ok: true, value: value as T } : { ok: false, issues: issuesOf(fn.errors, prefix) });
}

interface RawOperation {
  operationId: string;
  parameters?: (OperationParameter & { in: string })[];
  requestBody?: { required?: boolean; content: Record<string, { schema: object }> };
  responses?: Record<string, { content?: Record<string, { schema: object }> } | { $ref: string }>;
  security?: Record<string, string[]>[];
}

export class Contracts {
  private static current: Contracts | undefined;

  /** Checks bodies and responses exactly as sent. */
  private readonly strict: Ajv2020;
  /** Checks path, query and header values, which arrive as text: coerces types and fills defaults. */
  private readonly lenient: Ajv2020;
  private readonly operations = new Map<string, Operation>();
  private readonly tools = new Map<string, ToolDefinition>();
  private readonly cache = new Map<string, Validator>();

  static instance(): Contracts {
    Contracts.current ??= Contracts.load(contractsDir());
    return Contracts.current;
  }

  static load(dir: string): Contracts {
    const openapi = parseYaml(readFileSync(join(dir, "car-openapi.yaml"), "utf8")) as {
      paths: Record<string, Partial<Record<HttpMethod, RawOperation>>>;
      components: { schemas: Record<string, object>; responses: Record<string, { content?: Record<string, { schema: object }> }> };
    };
    const tools = JSON.parse(readFileSync(join(dir, "car-mcp-tools.json"), "utf8")) as { tools: ToolDefinition[] };
    const files: SchemaFiles = new Map();
    for (const file of readdirSync(join(dir, "schemas")).filter((f) => f.endsWith(".schema.json")).sort()) {
      files.set(file, JSON.parse(readFileSync(join(dir, "schemas", file), "utf8")));
    }
    return new Contracts(openapi, tools.tools, files);
  }

  /** The specification's schemas by $id. */
  private readonly specSchemas = new Map<string, Record<string, unknown>>();

  private constructor(
    openapi: {
      paths: Record<string, Partial<Record<HttpMethod, RawOperation>>>;
      components: { schemas: Record<string, object>; responses: Record<string, { content?: Record<string, { schema: object }> }> };
    },
    tools: ToolDefinition[],
    private readonly files: SchemaFiles,
  ) {
    for (const schema of files.values()) this.specSchemas.set(schema.$id, schema);
    const makeAjv = (lenient: boolean) => {
      const ajv = new Ajv2020({
        allErrors: true,
        strict: true,
        strictRequired: false,
        // The contract uses if/then without repeating "type" (Cad), which is valid JSON Schema.
        strictTypes: false,
        allowUnionTypes: true,
        coerceTypes: lenient ? "array" : false,
        useDefaults: lenient,
      });
      addFormats(ajv);
      // The OpenAPI document is registered whole so references resolve; these are its non-schema keywords.
      ajv.addVocabulary(["openapi", "info", "servers", "tags", "paths", "components", "security"]);
      for (const schema of this.files.values()) ajv.addSchema(schema);
      ajv.addSchema(anchorRefs({ $id: OPENAPI_ID, components: { schemas: openapi.components.schemas } }, this.files));
      return ajv;
    };
    this.strict = makeAjv(false);
    this.lenient = makeAjv(true);

    for (const [path, item] of Object.entries(openapi.paths)) {
      for (const method of HTTP_METHODS) {
        const raw = item[method];
        if (!raw) continue;
        this.operations.set(raw.operationId, this.toOperation(path, method, raw, openapi.components.responses));
      }
    }
    for (const tool of tools) {
      this.tools.set(tool.name, { ...tool, inputSchema: anchorRefs(tool.inputSchema, files), outputSchema: anchorRefs(tool.outputSchema, files) });
    }
  }

  private toOperation(
    path: string,
    method: HttpMethod,
    raw: RawOperation,
    sharedResponses: Record<string, { content?: Record<string, { schema: object }> }>,
  ): Operation {
    const scopes = (raw.security ?? []).flatMap((s) => Object.values(s).flat());
    const roles = scopes.map((s) => SCOPE_ROLES[s]).filter((r): r is Role => Boolean(r));
    if (roles.length === 0) throw new Error(`Operation ${raw.operationId} names no known scope`);
    const responses: Record<string, object | undefined> = {};
    for (const [status, response] of Object.entries(raw.responses ?? {})) {
      const resolved = "$ref" in response ? sharedResponses[response.$ref.split("/").pop() ?? ""] : response;
      const content = resolved?.content;
      const schema = content ? Object.values(content)[0]?.schema : undefined;
      responses[status] = schema ? anchorRefs(schema, this.files) : undefined;
    }
    const body = raw.requestBody;
    return {
      operationId: raw.operationId,
      method,
      path,
      expressPath: path.replace(/\{([^}]+)\}/g, ":$1"),
      minimumRole: roles[0] as Role,
      allowsAnonymous: (raw.security ?? []).some((s) => Object.keys(s).length === 0),
      parameters: (raw.parameters ?? []).map((p) => ({
        name: p.name,
        in: p.in as ParameterLocation,
        required: Boolean(p.required),
        schema: anchorRefs(p.schema, this.files),
      })),
      requestBody: body
        ? { required: Boolean(body.required), schema: anchorRefs(Object.values(body.content)[0]?.schema ?? {}, this.files) }
        : undefined,
      responses,
    };
  }

  operation(operationId: string): Operation {
    const op = this.operations.get(operationId);
    if (!op) throw new Error(`The contract has no operation ${operationId}`);
    return op;
  }

  allOperations(): Operation[] {
    return [...this.operations.values()];
  }

  tool(name: string): ToolDefinition {
    const tool = this.tools.get(name);
    if (!tool) throw new Error(`The contract has no MCP tool ${name}`);
    return tool;
  }

  allTools(): ToolDefinition[] {
    return [...this.tools.values()];
  }

  /**
   * A tool as tools/list gives it to clients: each schema made self-contained, with the specification schemas it
   * refers to embedded under $defs by their own $id (JSON Schema 2020-12 compound documents), so a client resolves
   * every reference without fetching anything.
   */
  publishedTool(name: string): ToolDefinition {
    const tool = this.tool(name);
    return { ...tool, inputSchema: this.selfContained(tool.inputSchema), outputSchema: this.selfContained(tool.outputSchema) };
  }

  /** The identifiers of the specification schemas this registry supports (CAR section 22). */
  schemaIds(options: { provisioning?: boolean } = {}): string[] {
    // The provider provisioning schemas (CAR 14.11) are supported only by a registry that offers provisioning.
    return [...this.specSchemas.keys()].filter((id) => options.provisioning || !id.includes("/provider-provisioning/")).sort();
  }

  /** Checks a value against one of the specification's schemas, by $id (optionally with a #fragment). */
  specValidator(id: string): Validator {
    return this.cached(`spec:${id}`, () => wrap(this.strict.compile({ $ref: id })));
  }

  private selfContained(schema: object): object {
    const embedded = referencedSchemas(schema, this.specSchemas);
    const $defs = Object.fromEntries([...embedded].map(([id, s]) => [id.split("/").slice(-2).join("-").replace(/\.schema\.json$/, ""), s]));
    return { type: "object", ...schema, ...(embedded.size ? { $defs } : {}) };
  }

  /**
   * Checks one location of a request (path, query or header) against the operation's parameters. Values are coerced
   * from text and defaults are filled in. Unknown query parameters are refused; unknown headers are ignored.
   */
  parameterValidator(operationId: string, location: ParameterLocation): Validator<Record<string, unknown>> {
    return this.cached(`${operationId}:${location}`, () => {
      const params = this.operation(operationId).parameters.filter((p) => p.in === location);
      // Header names arrive lower-cased.
      const key = (name: string) => (location === "header" ? name.toLowerCase() : name);
      const schema = {
        type: "object",
        properties: Object.fromEntries(params.map((p) => [key(p.name), p.schema])),
        required: params.filter((p) => p.required).map((p) => key(p.name)),
        additionalProperties: location !== "query",
      };
      return wrap(this.lenient.compile(schema), `/${location}`);
    });
  }

  /** Checks a request body against the operation's request schema. */
  bodyValidator(operationId: string): Validator {
    return this.cached(`${operationId}:body`, () => {
      const body = this.operation(operationId).requestBody;
      if (!body) throw new Error(`Operation ${operationId} takes no body`);
      return wrap(this.strict.compile(body.schema), "/body");
    });
  }

  /** Checks a response body against the contract, for contract tests and outgoing checks. */
  responseValidator(operationId: string, status: number): Validator {
    return this.cached(`${operationId}:response:${status}`, () => {
      const schema = this.operation(operationId).responses[String(status)];
      if (!schema) throw new Error(`Operation ${operationId} has no ${status} response body`);
      return wrap(this.strict.compile(schema));
    });
  }

  /** Checks a value against a named schema in components.schemas, such as CadInput. */
  schemaValidator(name: string): Validator {
    return this.cached(`schema:${name}`, () => wrap(this.strict.compile({ $ref: `${OPENAPI_ID}#/components/schemas/${name}` })));
  }

  /** Checks an MCP tool's input (filling defaults) or output against car-mcp-tools.json. */
  toolValidator(name: string, part: "input" | "output"): Validator<Record<string, unknown>> {
    return this.cached(`tool:${name}:${part}`, () => {
      const tool = this.tool(name);
      const ajv = part === "input" ? this.inputToolAjv() : this.strict;
      return wrap(ajv.compile(part === "input" ? tool.inputSchema : tool.outputSchema));
    }) as Validator<Record<string, unknown>>;
  }

  private toolInputAjv: Ajv2020 | undefined;

  /** Tool inputs arrive as JSON, so types are not coerced, but defaults are filled in. */
  private inputToolAjv(): Ajv2020 {
    if (!this.toolInputAjv) {
      this.toolInputAjv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, strictTypes: false, allowUnionTypes: true, useDefaults: true });
      addFormats(this.toolInputAjv);
      for (const schema of this.files.values()) this.toolInputAjv.addSchema(schema);
    }
    return this.toolInputAjv;
  }

  private cached<T>(key: string, build: () => Validator<T>): Validator<T> {
    let validator = this.cache.get(key) as Validator<T> | undefined;
    if (!validator) {
      validator = build();
      this.cache.set(key, validator as Validator);
    }
    return validator;
  }
}
