import { isRole, type Role } from "@/lib/roles";
import { ApiError } from "./api-error";
import { registryBaseUrl } from "@/lib/base-path";

/** The person using the portal, as the registry knows them. */
export interface PortalSession {
  /** False when the registry has no identity provider: everyone reads anonymously. */
  signInAvailable: boolean;
  signedIn: boolean;
  name?: string;
  email?: string;
  role?: Role;
  /** Namespaces this person may publish under. */
  namespaces: string[];
}

export interface SessionServiceOptions {
  /** Defaults to the registry serving the page: its origin and the path it is mounted at. */
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
}

/**
 * Portal sign-in (/auth, outside the CAR contract). Signing in and out leave the page: the provider has its own
 * sign-in page, and the session lives in an HttpOnly cookie the portal never reads.
 */
export class SessionService {
  private readonly baseUrl: string;
  private readonly fetch: typeof globalThis.fetch;

  constructor(options: SessionServiceOptions = {}) {
    this.baseUrl = options.baseUrl ?? registryBaseUrl();
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async current(): Promise<PortalSession> {
    const body = await this.request<Partial<PortalSession> & { role?: unknown }>("GET", "/auth/session");
    return {
      signInAvailable: body.signInAvailable === true,
      signedIn: body.signedIn === true,
      ...(body.name ? { name: body.name } : {}),
      ...(body.email ? { email: body.email } : {}),
      ...(isRole(body.role) ? { role: body.role } : {}),
      namespaces: Array.isArray(body.namespaces) ? body.namespaces : [],
    };
  }

  /** The address that starts sign-in and comes back to the given portal path. */
  signInHref(returnTo: string): string {
    return `${this.baseUrl}/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`;
  }

  /** Ends the session; returns where to go next (the provider's sign-out page, or the portal's start). */
  async signOut(): Promise<string> {
    const body = await this.request<{ signOutUrl?: string }>("POST", "/auth/sign-out");
    return body.signOutUrl ?? `${this.baseUrl}/`;
  }

  private async request<T>(method: string, path: string): Promise<T> {
    let res: Response;
    try {
      res = await this.fetch(`${this.baseUrl}${path}`, { method, headers: { accept: "application/json" }, credentials: "same-origin" });
    } catch (cause) {
      throw ApiError.network(cause);
    }
    const body = (await res.json().catch(() => ({}))) as unknown;
    if (!res.ok) throw new ApiError(res.status, typeof body === "object" && body !== null ? body : {});
    return body as T;
  }
}
