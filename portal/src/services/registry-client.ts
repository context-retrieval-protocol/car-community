import createClient, { type Client } from "openapi-fetch";
import type { paths } from "@/generated/contract";
import { ApiError, type Problem } from "./api-error";
import { registryBaseUrl } from "@/lib/base-path";

/** The typed REST client, generated from contracts/car-openapi.yaml. */
export type RegistryClient = Client<paths>;

export interface RegistryClientOptions {
  /** Defaults to the registry serving the page: its origin and the path it is mounted at. */
  baseUrl?: string;
  /** Replaced in tests. */
  fetch?: typeof globalThis.fetch;
}

export function createRegistryClient(options: RegistryClientOptions = {}): RegistryClient {
  return createClient<paths>({
    baseUrl: options.baseUrl ?? registryBaseUrl(),
    headers: { accept: "application/json" },
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
}

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** Waits for a client call and returns its data, or throws an ApiError carrying the registry's problem. */
export async function unwrap<T>(request: Promise<FetchResult<T>>): Promise<T> {
  const result = await settle(request);
  if (result.data === undefined) throw failure(result);
  return result.data;
}

/** Its data with the ETag the registry sent, for records saved with If-Match. */
export async function unwrapWithEtag<T>(request: Promise<FetchResult<T>>): Promise<{ data: T; etag: string }> {
  const result = await settle(request);
  if (result.data === undefined) throw failure(result);
  return { data: result.data, etag: result.response.headers.get("etag") ?? "" };
}

/** The same, for operations that answer with no body (204). */
export async function unwrapEmpty(request: Promise<FetchResult<unknown>>): Promise<void> {
  await settle(request);
}

async function settle<T>(request: Promise<FetchResult<T>>): Promise<FetchResult<T>> {
  let result: FetchResult<T>;
  try {
    result = await request;
  } catch (cause) {
    throw ApiError.network(cause);
  }
  if (result.error !== undefined || !result.response.ok) throw failure(result);
  return result;
}

function failure(result: FetchResult<unknown>): ApiError {
  const problem = typeof result.error === "object" && result.error !== null ? (result.error as Partial<Problem>) : {};
  return new ApiError(result.response.status, problem);
}
