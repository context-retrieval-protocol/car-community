import { Link, useSearchParams } from "react-router";
import { ListFooter } from "@/components/common/data/ListFooter";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { Section } from "@/components/common/layout/Section";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { ChangesTable } from "@/components/registry/ChangesTable";
import { useVersionChanges, useVersions } from "@/hooks/use-registry";
import { countOf, formatDate } from "@/lib/format";
import { changeSummary } from "@/lib/registry-labels";
import type { VersionEntry } from "@/services/registry.service";
import { useCurrentAuthority } from "./use-authority-context";

/** The address parameter naming the version whose changes are shown; the current one without it. */
const COMPARE = "compare";

function columns(currentVersion: string, shown: string): DataColumn<VersionEntry>[] {
  return [
    {
      id: "version",
      header: "Version",
      width: "14%",
      cell: (entry) =>
        entry.version === shown ? (
          <span aria-current="true">{entry.version}</span>
        ) : (
          <Link to={{ search: `?${COMPARE}=${entry.version}` }} aria-label={`Show what version ${entry.version} changed`}>
            {entry.version}
          </Link>
        ),
    },
    {
      id: "state",
      header: "State",
      width: "16%",
      cell: (entry) => (entry.version === currentVersion ? <StatusBadge label="Current" tone="good" /> : <StatusBadge label="Superseded" tone="neutral" />),
    },
    { id: "changed", header: "What changed", width: "38%", cell: changeSummary },
    { id: "by", header: "Published by", width: "18%", cell: (entry) => entry.publishedByName ?? entry.publishedBy },
    { id: "date", header: "Date", width: "14%", cell: (entry) => formatDate(entry.publishedAt) },
  ];
}

/** Every published version, newest first, and what one of them changed against the one before it (F14). */
export function HistoryTab() {
  const authority = useCurrentAuthority();
  const versions = useVersions(authority.authorityId);
  const [search] = useSearchParams();
  const asked = search.get(COMPARE);
  const shown = asked && /^[1-9][0-9]*$/.test(asked) && Number(asked) <= Number(authority.version) ? asked : authority.version;
  return (
    <>
      <Section title="Versions" description="Published versions cannot be changed. The identifier stays the same across all of them.">
        {versions.error ? (
          <ErrorState error={versions.error} onRetry={versions.refetch} />
        ) : versions.isPending ? (
          <LoadingState label="Loading versions" />
        ) : (
          <>
            <DataTable label="Versions" columns={columns(authority.version, shown)} rows={versions.items} rowKey={(entry) => entry.version} />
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
      <VersionChanges authorityId={authority.authorityId} version={shown} />
    </>
  );
}

/** "Version 3 to version 4": field, before and after. The first version has nothing to compare. */
function VersionChanges({ authorityId, version }: { authorityId: string; version: string }) {
  const changes = useVersionChanges(authorityId, version);
  if (changes.error) return <ErrorState error={changes.error} onRetry={() => void changes.refetch()} />;
  if (changes.isPending) return <LoadingState label="Loading what changed" />;
  const { previousVersion } = changes.data;
  if (!previousVersion) {
    return (
      <Section title={`Version ${version}`}>
        <p className="text-muted-foreground">The first registration: there is no earlier version to compare.</p>
      </Section>
    );
  }
  return (
    <Section title={`Version ${previousVersion} to version ${version}`}>
      <ChangesTable label={`Version ${previousVersion} to version ${version}`} changes={changes.data.changes} empty="Nothing in the description changed." />
    </Section>
  );
}
