import { Link } from "react-router";
import { ListFooter } from "@/components/common/data/ListFooter";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useDomains } from "@/hooks/use-registry";
import { countOf } from "@/lib/format";
import { authoritiesPath } from "@/lib/paths";
import type { DomainEntry } from "@/services/registry.service";

const COLUMNS: DataColumn<DomainEntry>[] = [
  {
    id: "domain",
    header: "Domain",
    width: "30%",
    cell: (domain) => (
      <>
        {domain.name}
        <div className="text-code text-muted-foreground">{domain.id}</div>
      </>
    ),
  },
  { id: "description", header: "Description", width: "52%", cell: (domain) => domain.description ?? <span className="text-muted-foreground">No description</span> },
  {
    id: "authorities",
    header: "Authorities",
    width: "18%",
    cell: (domain) => (
      <Link to={authoritiesPath({ domain: domain.id })} className="underline" aria-label={`${countOf(domain.authorityCount, "authority", "authorities")} in ${domain.name}`}>
        {domain.authorityCount}
      </Link>
    ),
  },
];

export function DomainsPage() {
  useDocumentTitle("Domains");
  const domains = useDomains();
  return (
    <>
      <PageHeader
        title="Domains"
        description="The areas of information that registered authorities declare. Sharing a domain does not mean sharing authority over everything in it."
      />
      {domains.error ? (
        <ErrorState error={domains.error} onRetry={domains.refetch} />
      ) : domains.isPending ? (
        <LoadingState label="Loading domains" />
      ) : (
        <>
          <DataTable
            label="Domains"
            columns={COLUMNS}
            rows={domains.items}
            rowKey={(domain) => domain.id}
            empty={<EmptyState title="No domains yet" description="Domains appear here once administrators add them." />}
          />
          <ListFooter
            count={countOf(domains.total ?? domains.items.length, "domain", "domains")}
            completeness={domains.completeness}
            hasMore={domains.hasMore}
            isLoadingMore={domains.isLoadingMore}
            onLoadMore={domains.loadMore}
          />
        </>
      )}
    </>
  );
}
