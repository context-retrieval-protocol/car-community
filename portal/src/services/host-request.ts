import { registryBaseUrl } from "@/lib/base-path";
import { ApiError } from "./api-error";

export interface HostRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON. */
  body?: unknown;
  /** Replaced in tests. */
  fetch?: typeof globalThis.fetch;
}

/**
 * Calls an API a host serves beside the registry's own, under the registry's address (path relative to it, such as
 * "v1/api-clients"), with the portal's session. Answers the JSON body, or undefined for 204; a refusal throws an
 * ApiError carrying the problem, as the registry client does.
 */
export async function hostRequest<T>(path: string, request: HostRequest = {}): Promise<T> {
  const address = new URL(path.replace(/^\//, ""), registryBaseUrl().replace(/\/?$/, "/"));
  const headers: Record<string, string> = { accept: "application/json" };
  if (request.body !== undefined) headers["content-type"] = "application/json";
  let response: Response;
  try {
    response = await (request.fetch ?? globalThis.fetch)(address, {
      method: request.method ?? "GET",
      headers,
      credentials: "same-origin",
      ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}),
    });
  } catch (cause) {
    throw ApiError.network(cause);
  }
  const text = await response.text();
  const body: unknown = text ? safeJson(text) : undefined;
  if (!response.ok) throw new ApiError(response.status, typeof body === "object" && body !== null ? body : {});
  return body as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
