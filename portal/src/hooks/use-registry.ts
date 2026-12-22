import { useQuery } from "@tanstack/react-query";
import { type AuthorityFilters, type AuthoritySummary, type DomainEntry, type VersionEntry } from "@/services/registry.service";
import { useRegistryService } from "@/services/registry-context";
import { usePagedQuery } from "./use-paged-query";

/** Query keys in one place, so a later write can invalidate exactly what it changed. */
export const registryKeys = {
  authorities: (filters: AuthorityFilters) => ["authorities", filters] as const,
  authority: (authorityId: string) => ["authority", authorityId] as const,
  endpoints: (authorityId: string) => ["authority", authorityId, "endpoints"] as const,
  versions: (authorityId: string) => ["authority", authorityId, "versions"] as const,
  domains: () => ["domains"] as const,
};

export function useAuthorities(filters: AuthorityFilters) {
  const service = useRegistryService();
  return usePagedQuery<AuthoritySummary>(registryKeys.authorities(filters), (cursor) => service.listAuthorities(filters, cursor));
}

export function useAuthority(authorityId: string | undefined) {
  const service = useRegistryService();
  return useQuery({
    queryKey: registryKeys.authority(authorityId ?? ""),
    queryFn: () => service.getAuthority(authorityId ?? ""),
    enabled: Boolean(authorityId),
  });
}

export function useEndpoints(authorityId: string) {
  const service = useRegistryService();
  return useQuery({ queryKey: registryKeys.endpoints(authorityId), queryFn: () => service.getEndpoints(authorityId) });
}

export function useVersions(authorityId: string) {
  const service = useRegistryService();
  return usePagedQuery<VersionEntry>(registryKeys.versions(authorityId), (cursor) => service.listVersions(authorityId, cursor));
}

export function useDomains() {
  const service = useRegistryService();
  return usePagedQuery<DomainEntry>(registryKeys.domains(), (cursor) => service.listDomains(cursor));
}
