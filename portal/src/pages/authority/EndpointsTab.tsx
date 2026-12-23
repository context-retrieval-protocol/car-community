import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { EndpointCard } from "@/components/registry/EndpointCard";
import { useEndpoints } from "@/hooks/use-registry";
import type { EndpointCheck } from "@/services/registry.service";
import { useCurrentAuthority } from "./use-authority-context";

function newestChecks(checks: EndpointCheck[] = []): Map<string, EndpointCheck> {
  const newest = new Map<string, EndpointCheck>();
  for (const check of checks) {
    const current = newest.get(check.endpointId);
    if (!current || current.checkedAt < check.checkedAt) newest.set(check.endpointId, check);
  }
  return newest;
}

export function EndpointsTab() {
  const authority = useCurrentAuthority();
  const query = useEndpoints(authority.authorityId);
  if (query.isPending) return <LoadingState label="Loading endpoints" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const checks = newestChecks(query.data.checks);
  return (
    <>
      <p className="max-w-[720px] text-muted-foreground">
        Connect to the authority directly. The registry does not relay traffic, and finding an endpoint here does not grant access to it.
      </p>
      {query.data.endpoints.length === 0 ? (
        <EmptyState title="No endpoints" description="This authority lists no endpoints at the moment." />
      ) : (
        query.data.endpoints.map((endpoint) => (
          <EndpointCard key={endpoint.endpointId} endpoint={endpoint} lastCheck={checks.get(endpoint.endpointId)} />
        ))
      )}
    </>
  );
}
