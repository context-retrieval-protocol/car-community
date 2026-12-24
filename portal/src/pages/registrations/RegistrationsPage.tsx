import { Link } from "react-router";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { ListFooter } from "@/components/common/data/ListFooter";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { RegistrationBadge } from "@/components/registry/AuthorityStatusBadges";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useDrafts, useRegistered } from "@/hooks/use-registry";
import { useSession } from "@/hooks/use-session";
import { countOf, formatDate } from "@/lib/format";
import { authorityPath, draftPath, REGISTER_PATH } from "@/lib/paths";
import { DRAFT_STATE } from "@/lib/registry-labels";
import { hasRole } from "@/lib/roles";
import type { AuthorityResult, Draft } from "@/services/registry.service";

/** One authority this person's groups publish: what is published, and the open draft if there is one. */
interface Registration {
  authorityId: string;
  name: string;
  published?: AuthorityResult["cad"];
  draft?: Draft;
  lastChanged: string;
}

/** Published authorities and open drafts, joined by identifier. A published draft is the authority itself. */
function registrations(published: AuthorityResult[], drafts: Draft[]): Registration[] {
  const byId = new Map<string, Registration>();
  for (const result of published) {
    byId.set(result.authorityId, { authorityId: result.authorityId, name: result.cad.name, published: result.cad, lastChanged: result.cad.updatedAt ?? result.retrievedAt ?? "" });
  }
  for (const draft of drafts.filter((d) => d.state !== "published")) {
    const id = draft.authorityId ?? "";
    const known = byId.get(id);
    const typed = (draft.cad as unknown as { name?: unknown }).name;
    const name = typeof typed === "string" && typed ? typed : id;
    byId.set(id, {
      authorityId: id,
      name: known?.name ?? name,
      published: known?.published,
      draft,
      lastChanged: !known || draft.updatedAt > known.lastChanged ? draft.updatedAt : known.lastChanged,
    });
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const COLUMNS: DataColumn<Registration>[] = [
  {
    id: "authority",
    header: "Authority",
    width: "40%",
    cell: (r) => (
      <>
        <Link to={r.draft ? draftPath(r.draft.id) : authorityPath(r.authorityId)}>{r.name || "Untitled draft"}</Link>
        <div className="text-code text-muted-foreground">{r.authorityId}</div>
      </>
    ),
  },
  {
    id: "published",
    header: "Published",
    width: "22%",
    cell: (r) =>
      r.published ? (
        <>
          Version {r.published.version}
          <br />
          <RegistrationBadge status={r.published.status.registration} />
        </>
      ) : (
        <span className="text-muted-foreground">Not published</span>
      ),
  },
  {
    id: "draft",
    header: "Draft",
    width: "20%",
    cell: (r) =>
      r.draft ? (
        <>
          <StatusBadge {...DRAFT_STATE[r.draft.state]} />
          {r.draft.reviewNote && <div className="pt-1 text-[13px] leading-[18px] text-muted-foreground">{r.draft.reviewNote}</div>}
        </>
      ) : (
        <span className="text-muted-foreground">None</span>
      ),
  },
  { id: "changed", header: "Last changed", width: "18%", cell: (r) => formatDate(r.lastChanged) },
];

/** Registrations (the Registrations board): the authorities this person's groups publish, and their drafts. */
export function RegistrationsPage() {
  useDocumentTitle("Registrations");
  const session = useSession();
  const seesAll = hasRole(session.data?.role, "reviewer");
  const namespaces = seesAll ? undefined : (session.data?.namespaces ?? []);
  const published = useRegistered(namespaces, session.isSuccess);
  const drafts = useDrafts(session.isSuccess);
  const error = published.error ?? drafts.error;
  const rows = registrations(published.items, drafts.items);

  return (
    <>
      <PageHeader
        title="Registrations"
        description="Authorities your groups publish and maintain."
        actions={
          <Button asChild>
            <Link to={REGISTER_PATH}>Register an authority</Link>
          </Button>
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void Promise.all([published.refetch(), drafts.refetch()])} />
      ) : published.isPending || drafts.isPending ? (
        <LoadingState label="Loading registrations" />
      ) : (
        <>
          <DataTable
            label="Registrations"
            columns={COLUMNS}
            rows={rows}
            rowKey={(r) => r.authorityId}
            minWidth={720}
            empty={<EmptyState title="Nothing registered yet" description="Register an authority under a namespace you may publish to." />}
          />
          <ListFooter
            count={countOf(rows.length, "registration", "registrations")}
            completeness={published.completeness === "partial" || drafts.completeness === "partial" ? "partial" : "complete"}
            hasMore={published.hasMore || drafts.hasMore}
            isLoadingMore={published.isLoadingMore || drafts.isLoadingMore}
            onLoadMore={() => {
              if (published.hasMore) published.loadMore();
              if (drafts.hasMore) drafts.loadMore();
            }}
          />
        </>
      )}
    </>
  );
}
