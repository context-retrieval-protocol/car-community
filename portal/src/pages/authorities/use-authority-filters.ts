import { useSearchParams } from "react-router";
import type { AuthorityFilters, RegistrationStatus } from "@/services/registry.service";

const STATUSES: RegistrationStatus[] = ["active", "deprecated", "withdrawn"];

/** The Authorities filters live in the address, so a filtered list can be shared and the back button works. */
export function useAuthorityFilters(): [AuthorityFilters, (change: AuthorityFilters) => void] {
  const [params, setParams] = useSearchParams();
  const status = params.get("status");
  const filters: AuthorityFilters = {
    ...(params.get("q") ? { q: params.get("q") ?? "" } : {}),
    ...(params.get("domain") ? { domain: params.get("domain") ?? "" } : {}),
    ...(status && (STATUSES as string[]).includes(status) ? { registration: status as RegistrationStatus } : {}),
  };
  const setFilters = (change: AuthorityFilters) => {
    const next = { ...filters, ...change };
    const query = new URLSearchParams();
    if (next.q) query.set("q", next.q);
    if (next.domain) query.set("domain", next.domain);
    if (next.registration) query.set("status", next.registration);
    setParams(query, { replace: true });
  };
  return [filters, setFilters];
}
