import type { AuthorityFilters } from "@/services/registry.service";

/** Every portal address is built here, so links and routes cannot drift apart. */

export type AuthorityTab = "endpoints" | "semantic-model" | "history" | "description";

export function authorityPath(authorityId: string, tab?: AuthorityTab): string {
  const base = `/authorities/${encodeURIComponent(authorityId)}`;
  return tab ? `${base}/${tab}` : base;
}

export function authoritiesPath(filters: AuthorityFilters = {}): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.domain) params.set("domain", filters.domain);
  if (filters.registration) params.set("status", filters.registration);
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

export const DOMAINS_PATH = "/domains";
export const CONNECT_PATH = "/connect";
export const ACCESS_PATH = "/access";
export const AUDIT_PATH = "/audit";
export const SETTINGS_PATH = "/settings";
export const NAMESPACES_PATH = "/namespaces";
export const REGISTRATIONS_PATH = "/registrations";
export const REGISTER_PATH = "/registrations/new";

/** A change to a published authority: its open draft if it has one, otherwise a new one from its current CAD. */
export function changePath(authorityId: string): string {
  return `${REGISTER_PATH}?${new URLSearchParams({ authority: authorityId })}`;
}

export const REVIEWS_PATH = "/reviews";

/** A submission waiting for review, on Review a change. */
export function reviewPath(draftId: string): string {
  return `${REVIEWS_PATH}/${encodeURIComponent(draftId)}`;
}

/** A saved draft, opened in the Register form. */
export function draftPath(draftId: string): string {
  return `${REGISTRATIONS_PATH}/drafts/${encodeURIComponent(draftId)}`;
}
export const SIGN_IN_FAILED_PATH = "/sign-in-failed";
