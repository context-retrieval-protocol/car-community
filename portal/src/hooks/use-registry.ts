import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type AuthorityFilters,
  type AuthorityResult,
  type AuditFilters,
  type DomainEntry,
  type InformationDomain,
  type Settings,
  type EndpointList,
  type Draft,
  type DraftInput,
  type Namespace,
  type RoleAssignment,
  type RoleAssignmentInput,
  type StatusInput,
  type VerificationInput,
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
  versionChanges: (authorityId: string, version: string) => ["authority", authorityId, "versions", version, "changes"] as const,
  domains: () => ["domains"] as const,
  registry: () => ["registry"] as const,
  roleAssignments: () => ["role-assignments"] as const,
  namespaces: () => ["namespaces"] as const,
  audit: (filters: AuditFilters) => ["audit", filters] as const,
  settings: () => ["settings"] as const,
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

/** The authority as a status change starts from, with its ETag; read afresh each time the dialog opens. */
export function useAuthorityForChange(authorityId: string, enabled: boolean) {
  const service = useRegistryService();
  // Its own key, outside the authority's: a change refreshes the authority's pages, never the form it was made from.
  return useQuery({ queryKey: ["status-change", authorityId], queryFn: () => service.getAuthorityForChange(authorityId), enabled, gcTime: 0, staleTime: 0 });
}

/** A status change shows on the authority's pages and in every list that names its status. */
export function useSetStatus() {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ authorityId, etag, input }: { authorityId: string; etag: string; input: StatusInput }) => service.setStatus(authorityId, etag, input),
    onSuccess: (cad) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: registryKeys.authority(cad.authorityId) }),
        queryClient.invalidateQueries({ queryKey: ["authorities"] }),
        queryClient.invalidateQueries({ queryKey: ["registered"] }),
      ]),
  });
}

/** A verification shows on the authority's pages and in discovery's verified filter. */
function useAfterVerification() {
  const queryClient = useQueryClient();
  return (authorityId: string) =>
    Promise.all([queryClient.invalidateQueries({ queryKey: registryKeys.authority(authorityId) }), queryClient.invalidateQueries({ queryKey: ["authorities"] })]);
}

/** Checks one endpoint now; its card shows the new result from the answer, without reading the list again. */
export function useCheckEndpoint(authorityId: string) {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (endpointId: string) => service.checkEndpoints(authorityId, [endpointId]),
    onSuccess: (answer) =>
      queryClient.setQueryData<EndpointList>(registryKeys.endpoints(authorityId), (current) => {
        if (!current) return current;
        const fresh = new Map((answer.checks ?? []).map((c) => [c.endpointId, c]));
        return { ...current, checks: [...(current.checks ?? []).filter((c) => !fresh.has(c.endpointId)), ...fresh.values()] };
      }),
  });
}

export function useRecordVerification() {
  const service = useRegistryService();
  const after = useAfterVerification();
  return useMutation({
    mutationFn: ({ authorityId, input }: { authorityId: string; input: VerificationInput }) => service.recordVerification(authorityId, input),
    onSuccess: (_verification, { authorityId }) => after(authorityId),
  });
}

export function useRevokeVerification() {
  const service = useRegistryService();
  const after = useAfterVerification();
  return useMutation({
    mutationFn: ({ authorityId, verificationId }: { authorityId: string; verificationId: string }) => service.revokeVerification(authorityId, verificationId),
    onSuccess: (_none, { authorityId }) => after(authorityId),
  });
}

export function useVersionChanges(authorityId: string, version: string | undefined) {
  const service = useRegistryService();
  return useQuery({
    queryKey: registryKeys.versionChanges(authorityId, version ?? ""),
    queryFn: () => service.getVersionChanges(authorityId, version ?? ""),
    enabled: Boolean(version),
  });
}

export function useDomains() {
  const service = useRegistryService();
  return usePagedQuery<DomainEntry>(registryKeys.domains(), (cursor) => service.listDomains(cursor));
}

/** One page of the audit log, newest first, as the filters choose (administrators only); the page before stays shown while the next loads. */
export function useAuditPage(filters: AuditFilters, cursor: string | undefined) {
  const service = useRegistryService();
  return useQuery({ queryKey: [...registryKeys.audit(filters), cursor ?? "first"], queryFn: () => service.listAuditEvents(filters, cursor), placeholderData: keepPreviousData });
}

/** The settings with the ETag a change must name; read afresh each time the page opens. */
export function useSettings() {
  const service = useRegistryService();
  return useQuery({ queryKey: registryKeys.settings(), queryFn: () => service.getSettings(), staleTime: 0 });
}

export function useSaveSettings() {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ etag, settings }: { etag: string; settings: Settings }) => service.putSettings(etag, settings),
    // The answer is the settings as saved, with their new ETag.
    onSuccess: (saved) => queryClient.setQueryData(registryKeys.settings(), saved),
  });
}

export function useSaveDomain() {
  const service = useRegistryService();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (domain: InformationDomain) => service.putDomain(domain),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: registryKeys.domains() }),
  });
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
  queue: () => ["drafts", "queue"] as const,
  ofAuthority: (authorityId: string) => ["drafts", "authority", authorityId] as const,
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

/** The review queue: submissions waiting for a reviewer, oldest first. */
export function useReviewQueue(enabled = true) {
  const service = useRegistryService();
  return usePagedQuery<Draft>(draftKeys.queue(), (cursor) => service.listDrafts(cursor, { state: "in_review" }), enabled);
}

/** The open draft of an authority (draft, in review or returned), if it has one; there is at most one. */
export function useOpenDraft(authorityId: string | undefined) {
  const service = useRegistryService();
  return useQuery({
    queryKey: draftKeys.ofAuthority(authorityId ?? ""),
    queryFn: async () => (await service.listDrafts(undefined, { authorityId })).items.find((d) => d.state !== "published") ?? null,
    enabled: Boolean(authorityId),
  });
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

/** Every step in review changes drafts, the queue and, once published, the authority's own pages. */
function useAfterReview() {
  const queryClient = useQueryClient();
  return (authorityId: string | undefined) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: draftKeys.drafts() }),
      queryClient.invalidateQueries({ queryKey: ["registered"] }),
      ...(authorityId ? [queryClient.invalidateQueries({ queryKey: registryKeys.authority(authorityId) })] : []),
      queryClient.invalidateQueries({ queryKey: ["authorities"] }),
    ]);
}

export function useSubmitDraft() {
  const service = useRegistryService();
  const after = useAfterReview();
  return useMutation({
    mutationFn: ({ draftId, etag }: { draftId: string; etag: string }) => service.submitDraft(draftId, etag),
    onSuccess: (saved) => after(saved.draft.authorityId),
  });
}

export function useApproveDraft() {
  const service = useRegistryService();
  const after = useAfterReview();
  return useMutation({
    mutationFn: ({ draftId, etag, note }: { draftId: string; etag: string; note?: string }) => service.approveDraft(draftId, etag, note),
    onSuccess: (cad) => after(cad.authorityId),
  });
}

export function useReturnDraft() {
  const service = useRegistryService();
  const after = useAfterReview();
  return useMutation({
    mutationFn: ({ draftId, etag, note }: { draftId: string; etag: string; note: string }) => service.returnDraft(draftId, etag, note),
    onSuccess: (saved) => after(saved.draft.authorityId),
  });
}
