import { useState } from "react";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { ListFooter } from "@/components/common/data/ListFooter";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { VerifiedMark } from "@/components/common/status/VerifiedMark";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useNamespaces } from "@/hooks/use-registry";
import { useSession } from "@/hooks/use-session";
import { countOf } from "@/lib/format";
import { NAMESPACE_STATE } from "@/lib/registry-labels";
import { hasRole } from "@/lib/roles";
import type { Namespace } from "@/services/registry.service";
import { type ProveControlTarget, ProveControlDialog } from "./ProveControlDialog";

/** How control stands: the date of proof, or what is still to do (which only an administrator can do). */
function Control({ namespace, onProve }: { namespace: Namespace; onProve?: (namespace: Namespace) => void }) {
  if (namespace.state === "verified" && namespace.verifiedAt) return <VerifiedMark verifiedAt={namespace.verifiedAt} basis="DNS record, rechecked daily" />;
  const action = namespace.state === "failed" ? "Fix the DNS record" : "Finish the DNS record";
  return (
    <>
      <StatusBadge {...NAMESPACE_STATE[namespace.state]} />
      {onProve && (
        <div className="pt-1 text-[13px] leading-[18px]">
          <Button
            type="button"
            variant="link"
            className="h-auto p-0 text-[13px] text-foreground underline"
            aria-label={`${action} for ${namespace.name}`}
            onClick={() => onProve(namespace)}
          >
            {action}
          </Button>
        </div>
      )}
    </>
  );
}

function columns(onProve?: (namespace: Namespace) => void): DataColumn<Namespace>[] {
  return [
    { id: "namespace", header: "Namespace", width: "28%", cell: (n) => n.name },
    { id: "control", header: "Control", width: "30%", cell: (n) => <Control namespace={n} onProve={onProve} /> },
    { id: "publishers", header: "Who can publish", width: "26%", cell: (n) => (n.publisherGroups?.length ? n.publisherGroups.join(", ") : <span className="text-muted-foreground">No publisher group</span>) },
    { id: "authorities", header: "Authorities", width: "16%", cell: (n) => n.authorityCount ?? 0 },
  ];
}

/** Namespaces (F18, F24): the domain names authorities are registered under, and the proof that their publishers control them. */
export function NamespacesPage() {
  useDocumentTitle("Namespaces");
  const namespaces = useNamespaces();
  const isAdministrator = hasRole(useSession().data?.role, "administrator");
  const [target, setTarget] = useState<ProveControlTarget | undefined>();
  const prove = isAdministrator ? (namespace: Namespace) => setTarget({ kind: "existing", namespace }) : undefined;

  return (
    <>
      <PageHeader
        title="Namespaces"
        description="A publisher proves control of a domain name before registering authorities under it."
        actions={
          isAdministrator ? (
            <Button type="button" onClick={() => setTarget({ kind: "new" })}>
              Add namespace
            </Button>
          ) : undefined
        }
      />
      {namespaces.error ? (
        <ErrorState error={namespaces.error} onRetry={namespaces.refetch} />
      ) : namespaces.isPending ? (
        <LoadingState label="Loading namespaces" />
      ) : (
        <>
          <DataTable
            label="Namespaces"
            columns={columns(prove)}
            rows={namespaces.items}
            rowKey={(n) => n.name}
            minWidth={720}
            empty={
              <EmptyState
                title="No namespaces yet"
                description={isAdministrator ? "Add the domain names your publishers register authorities under." : "An administrator adds the namespaces you may publish under."}
              />
            }
          />
          <ListFooter
            count={countOf(namespaces.total ?? namespaces.items.length, "namespace", "namespaces")}
            completeness={namespaces.completeness}
            hasMore={namespaces.hasMore}
            isLoadingMore={namespaces.isLoadingMore}
            onLoadMore={namespaces.loadMore}
          />
        </>
      )}
      <ProveControlDialog target={target} onClose={() => setTarget(undefined)} />
    </>
  );
}
