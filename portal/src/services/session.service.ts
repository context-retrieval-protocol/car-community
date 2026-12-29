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
  /** The organization this registry belongs to, when the registry names it. */
  organization?: string;
  /** The identity provider the person signed in with, when the registry names it. */
  provider?: string;
  /** When the session began and when it ends (ISO 8601). */
  signedInAt?: string;
  expiresAt?: string;
  /** Each role the person holds, and the group it comes from. */
  roleGrants: RoleGrant[];
}

/** A role, and the group whose role assignment gives it; a publisher role names its namespace. */
export interface RoleGrant {
  role: Role;
  group: string;
  namespace?: string;
}

/** The registry's answer is read defensively: a field of the wrong type, or empty, is left out. */
function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function instant(value: unknown): string | undefined {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : undefined;
}

function grants(value: unknown): RoleGrant[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const fields = item as Record<string, unknown>;
    const group = text(fields.group);
    const namespace = text(fields.namespace);
    if (!isRole(fields.role) || !group) return [];
    return [{ role: fields.role, group, ...(namespace ? { namespace } : {}) }];
  });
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
    const body = await this.request<Record<string, unknown>>("GET", "/auth/session");
    const name = text(body.name);
    const email = text(body.email);
    const organization = text(body.organization);
    const provider = text(body.provider);
    const signedInAt = instant(body.signedInAt);
    const expiresAt = instant(body.expiresAt);
    return {
      signInAvailable: body.signInAvailable === true,
      signedIn: body.signedIn === true,
      ...(name ? { name } : {}),
      ...(email ? { email } : {}),
      ...(isRole(body.role) ? { role: body.role } : {}),
      namespaces: Array.isArray(body.namespaces) ? body.namespaces.filter((n): n is string => typeof n === "string") : [],
      ...(organization ? { organization } : {}),
      ...(provider ? { provider } : {}),
      ...(signedInAt ? { signedInAt } : {}),
      ...(expiresAt ? { expiresAt } : {}),
      roleGrants: grants(body.roleGrants),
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
