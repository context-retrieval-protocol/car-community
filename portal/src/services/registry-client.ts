import createClient, { type Client } from "openapi-fetch";
import type { paths } from "@/generated/contract";
import { ApiError, type Problem } from "./api-error";

/** The typed REST client, generated from contracts/car-openapi.yaml. */
export type RegistryClient = Client<paths>;

export interface RegistryClientOptions {
  /** Defaults to the page's own origin: the registry service serves the portal. */
  baseUrl?: string;
  /** Replaced in tests. */
  fetch?: typeof globalThis.fetch;
}

export function createRegistryClient(options: RegistryClientOptions = {}): RegistryClient {
  return createClient<paths>({
    baseUrl: options.baseUrl ?? window.location.origin,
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
  let result: FetchResult<T>;
  try {
    result = await request;
  } catch (cause) {
    throw ApiError.network(cause);
  }
  if (result.error !== undefined || result.data === undefined) {
    const problem = typeof result.error === "object" && result.error !== null ? (result.error as Partial<Problem>) : {};
    throw new ApiError(result.response.status, problem);
  }
  return result.data;
}
