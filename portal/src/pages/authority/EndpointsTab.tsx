import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { EndpointCard } from "@/components/registry/EndpointCard";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { useCheckEndpoint, useEndpoints } from "@/hooks/use-registry";
import { useSession } from "@/hooks/use-session";
import { mayPublishUnder } from "@/lib/roles";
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
  const session = useSession();
  // Its publishers may check an endpoint now (F22); everyone sees the hourly result.
  const checker = useCheckEndpoint(authority.authorityId);
  const mayCheck = mayPublishUnder(session.data, authority.authorityId.split(":")[2] ?? "");
  if (query.isPending) return <LoadingState label="Loading endpoints" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const checks = newestChecks(query.data.checks);
  return (
    <>
      <p className="max-w-[720px] text-muted-foreground">
        Connect to the authority directly. The registry does not relay traffic, and finding an endpoint here does not grant access to it.
      </p>
      {checker.error && <ProblemMessage error={checker.error} />}
      {query.data.endpoints.length === 0 ? (
        <EmptyState title="No endpoints" description="This authority lists no endpoints at the moment." />
      ) : (
        query.data.endpoints.map((endpoint) => (
          <EndpointCard
            key={endpoint.endpointId}
            endpoint={endpoint}
            lastCheck={checks.get(endpoint.endpointId)}
            check={mayCheck ? { run: () => checker.mutate(endpoint.endpointId), running: checker.isPending && checker.variables === endpoint.endpointId } : undefined}
          />
        ))
      )}
    </>
  );
}
