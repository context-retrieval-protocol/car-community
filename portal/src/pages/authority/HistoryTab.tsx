import { ListFooter } from "@/components/common/data/ListFooter";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { Section } from "@/components/common/layout/Section";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { useVersions } from "@/hooks/use-registry";
import { countOf, formatDate } from "@/lib/format";
import { changeSummary } from "@/lib/registry-labels";
import type { VersionEntry } from "@/services/registry.service";
import { useCurrentAuthority } from "./use-authority-context";

function columns(currentVersion: string): DataColumn<VersionEntry>[] {
  return [
    { id: "version", header: "Version", width: "14%", cell: (entry) => entry.version },
    {
      id: "state",
      header: "State",
      width: "16%",
      cell: (entry) => (entry.version === currentVersion ? <StatusBadge label="Current" tone="good" /> : <StatusBadge label="Superseded" tone="neutral" />),
    },
    { id: "changed", header: "What changed", width: "38%", cell: changeSummary },
    { id: "by", header: "Published by", width: "18%", cell: (entry) => entry.publishedBy },
    { id: "date", header: "Date", width: "14%", cell: (entry) => formatDate(entry.publishedAt) },
  ];
}

/** Every published version, newest first. Differences between versions arrive with review and publication (plan step 9). */
export function HistoryTab() {
  const authority = useCurrentAuthority();
  const versions = useVersions(authority.authorityId);
  return (
    <Section title="Versions" description="Published versions cannot be changed. The identifier stays the same across all of them.">
      {versions.error ? (
        <ErrorState error={versions.error} onRetry={versions.refetch} />
      ) : versions.isPending ? (
        <LoadingState label="Loading versions" />
      ) : (
        <>
          <DataTable label="Versions" columns={columns(authority.version)} rows={versions.items} rowKey={(entry) => entry.version} />
          <ListFooter
            count={countOf(versions.total ?? versions.items.length, "version", "versions")}
            completeness={versions.completeness}
            hasMore={versions.hasMore}
            isLoadingMore={versions.isLoadingMore}
            onLoadMore={versions.loadMore}
          />
        </>
      )}
    </Section>
  );
}
