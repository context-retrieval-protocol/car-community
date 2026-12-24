import { useState } from "react";
import { ListFooter } from "@/components/common/data/ListFooter";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorities, useDomains } from "@/hooks/use-registry";
import { countOf } from "@/lib/format";
import { AuthorityResults } from "./AuthorityResults";
import { AuthoritySearch, AuthoritySelectFilters } from "./AuthorityFilterFields";
import { useAuthorityFilters } from "./use-authority-filters";

export const ORDER_NOTE = "Sorted by name. Order is not a recommendation.";

/** The directory: search and filter the authorities this registry holds. */
export function AuthoritiesPage() {
  useDocumentTitle("Authorities");
  const [filters, setFilters] = useAuthorityFilters();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const authorities = useAuthorities(filters);
  const domains = useDomains();
  const filtered = Boolean(filters.q || filters.domain || filters.registration);
  const clear = () => setFilters({ q: undefined, domain: undefined, registration: undefined });

  const empty = (
    <EmptyState
      title={filtered ? "No authorities match" : "No authorities yet"}
      description={filtered ? "Change the search or filters to see more." : "Authorities appear here once they are registered."}
      action={
        filtered && (
          <Button type="button" variant="outline" onClick={clear}>
            Clear filters
          </Button>
        )
      }
    />
  );

  return (
    <>
      <PageHeader title="Authorities" description="Find who controls the information you need, and how to connect to them." />
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap">
        <AuthoritySearch value={filters.q ?? ""} onSearch={(q) => setFilters({ q: q || undefined })} className="max-md:h-11 max-md:text-base md:flex-[1_1_280px]" />
        <AuthoritySelectFilters filters={filters} domains={domains.items} onChange={setFilters} className="hidden md:block md:flex-[0_1_220px]" />
        <Dialog open={filtersOpen} onOpenChange={setFiltersOpen}>
          <DialogTrigger asChild>
            <Button type="button" variant="outline" size="touch" className="md:hidden">
              Filters
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Filters</DialogTitle>
              <DialogDescription>Show authorities in one domain or with one registration status.</DialogDescription>
            </DialogHeader>
            <AuthoritySelectFilters filters={filters} domains={domains.items} onChange={setFilters} labelled />
            <DialogFooter>
              <Button type="button" size="touch" onClick={() => setFiltersOpen(false)}>
                Show authorities
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {authorities.error ? (
        <ErrorState error={authorities.error} onRetry={authorities.refetch} />
      ) : authorities.isPending ? (
        <LoadingState label="Loading authorities" />
      ) : (
        <>
          <AuthorityResults results={authorities.items} warnings={authorities.warnings} empty={empty} />
          <ListFooter
            count={countOf(authorities.total ?? authorities.items.length, "authority", "authorities")}
            completeness={authorities.completeness}
            hasMore={authorities.hasMore}
            isLoadingMore={authorities.isLoadingMore}
            onLoadMore={authorities.loadMore}
            orderNote={ORDER_NOTE}
          />
        </>
      )}
    </>
  );
}
