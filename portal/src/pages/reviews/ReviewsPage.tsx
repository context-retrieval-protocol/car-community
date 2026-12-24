import { Link } from "react-router";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { ListFooter } from "@/components/common/data/ListFooter";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useReviewQueue } from "@/hooks/use-registry";
import { countOf, formatDate } from "@/lib/format";
import { reviewPath } from "@/lib/paths";
import { draftChange, draftName, submitter } from "@/lib/registry-labels";
import type { Draft } from "@/services/registry.service";

const COLUMNS: DataColumn<Draft>[] = [
  {
    id: "authority",
    header: "Authority",
    width: "40%",
    cell: (draft) => (
      <>
        <Link to={reviewPath(draft.id)}>{draftName(draft)}</Link>
        <div className="text-code text-muted-foreground">{draft.authorityId}</div>
      </>
    ),
  },
  { id: "change", header: "Change", width: "24%", cell: draftChange },
  { id: "by", header: "Submitted by", width: "20%", cell: submitter },
  { id: "submitted", header: "Submitted", width: "16%", cell: (draft) => (draft.submittedAt ? formatDate(draft.submittedAt) : "") },
];

/** Reviews (the Reviews board): drafts waiting for approval, oldest first (F13). */
export function ReviewsPage() {
  useDocumentTitle("Reviews");
  const queue = useReviewQueue();
  return (
    <>
      <PageHeader title="Reviews" description="Drafts waiting for approval, oldest first." />
      {queue.error ? (
        <ErrorState error={queue.error} onRetry={queue.refetch} />
      ) : queue.isPending ? (
        <LoadingState label="Loading reviews" />
      ) : (
        <>
          <DataTable
            label="Reviews"
            columns={COLUMNS}
            rows={queue.items}
            rowKey={(draft) => draft.id}
            minWidth={720}
            empty={<EmptyState title="Nothing waiting for review" description="Submitted drafts appear here until they are approved or returned." />}
          />
          <ListFooter
            count={countOf(queue.total ?? queue.items.length, "draft waiting", "drafts waiting")}
            completeness={queue.completeness}
            hasMore={queue.hasMore}
            isLoadingMore={queue.isLoadingMore}
            onLoadMore={queue.loadMore}
          />
        </>
      )}
    </>
  );
}
