import { Button } from "@/components/ui/button";

interface ListFooterProps {
  /** "6 authorities" */
  count: string;
  completeness: "complete" | "partial";
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
  /** A note on the order, such as that it is not a ranking. */
  orderNote?: string;
}

/** Under a list: how many, whether the registry says the result is complete, the order, and the next page. */
export function ListFooter({ count, completeness, hasMore, isLoadingMore, onLoadMore, orderNote }: ListFooterProps) {
  return (
    <div className="flex flex-col gap-3">
      {hasMore && (
        <div>
          <Button type="button" variant="outline" onClick={onLoadMore} disabled={isLoadingMore}>
            {isLoadingMore ? "Loading" : "Show more"}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-3 text-small text-muted-foreground">
        <span>
          {count}. {completeness === "complete" ? "Complete result." : "Partial result: some sources did not answer."}
        </span>
        {orderNote && <span>{orderNote}</span>}
      </div>
    </div>
  );
}
