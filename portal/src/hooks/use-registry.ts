import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type AuthorityFilters,
  type AuthorityResult,
  type DomainEntry,
  type Draft,
  type DraftInput,
  type Namespace,
  type RoleAssignment,
  type RoleAssignmentInput,
  type VersionEntry,
} from "@/services/registry.service";
import { useRegistryService } from "@/services/registry-context";
import { usePagedQuery } from "./use-paged-query";

/** Query keys in one place, so a later write can invalidate exactly what it changed. */
export const registryKeys = {
  authorities: (filters: AuthorityFilters) => ["authorities", filters] as const,
  authority: (authorityId: string) => ["authority", authorityId] as const,
  endpoints: (authorityId: string) => ["authority", authorityId, "endpoints"] as const,
  versions: (authorityId: string) => ["authority", authorityId, "versions"] as const,
  domains: () => ["domains"] as const,
  registry: () => ["registry"] as const,
  roleAssignments: () => ["role-assignments"] as const,
  namespaces: () => ["namespaces"] as const,
};

export function useAuthorities(filters: AuthorityFilters) {
  const service = useRegistryService();
  return usePagedQuery<AuthorityResult>(registryKeys.authorities(filters), (cursor) => service.listAuthorities(filters, cursor));
}

export function useAuthority(authorityId: string | undefined) {
  const service = useRegistryService();
  return useQuery({
    queryKey: registryKeys.authority(authorityId ?? ""),
    queryFn: () => service.getAuthority(authorityId ?? ""),
    enabled: Boolean(authorityId),
  });
}

/** What this registry is; it never changes while the portal is open. */
export function useRegistryInfo() {
  const service = useRegistryService();
  return useQuery({ queryKey: registryKeys.registry(), queryFn: () => service.getRegistryInfo(), staleTime: Infinity });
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

export function useRoleAssignments() {
  const service = useRegistryService();
  return usePagedQuery<RoleAssignment>(registryKeys.roleAssignments(), (cursor) => service.listRoles(cursor));
}

export function useAssignRole() {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RoleAssignmentInput) => service.assignRole(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: registryKeys.roleAssignments() }),
  });
}

export function useRemoveRole() {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (assignmentId: string) => service.removeRole(assignmentId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: registryKeys.roleAssignments() }),
  });
}

export function useNamespaces() {
  const service = useRegistryService();
  return usePagedQuery<Namespace>(registryKeys.namespaces(), (cursor) => service.listNamespaces(cursor));
}

export function useAddNamespace() {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => service.addNamespace(name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: registryKeys.namespaces() }),
  });
}

export function useCheckNamespace() {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (namespace: string) => service.checkNamespace(namespace),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: registryKeys.namespaces() }),
  });
}

export const draftKeys = {
  drafts: () => ["drafts"] as const,
  draft: (draftId: string) => ["drafts", draftId] as const,
  registered: (namespaces: string[] | undefined) => ["registered", namespaces ?? "all"] as const,
};

/** Authorities under the given namespaces, every state; all of them without namespaces. */
export function useRegistered(namespaces: string[] | undefined, enabled = true) {
  const service = useRegistryService();
  return usePagedQuery<AuthorityResult>(draftKeys.registered(namespaces), (cursor) => service.listRegistered(namespaces, cursor), enabled);
}

export function useDrafts(enabled = true) {
  const service = useRegistryService();
  return usePagedQuery<Draft>(draftKeys.drafts(), (cursor) => service.listDrafts(cursor), enabled);
}

export function useDraft(draftId: string | undefined) {
  const service = useRegistryService();
  return useQuery({ queryKey: draftKeys.draft(draftId ?? ""), queryFn: () => service.getDraft(draftId ?? ""), enabled: Boolean(draftId) });
}

/** Creates the draft on the first save and saves it with its ETag after that; the checks run after every save. */
export function useSaveDraft() {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ draftId, etag, input }: { draftId?: string; etag?: string; input: DraftInput }) => {
      const saved = draftId && etag ? await service.saveDraft(draftId, etag, input) : await service.createDraft(input);
      const report = await service.checkDraft(saved.draft.id);
      return { ...saved, report };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: draftKeys.drafts() }),
  });
}

export function useDeleteDraft() {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (draftId: string) => service.deleteDraft(draftId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: draftKeys.drafts() }),
  });
}
