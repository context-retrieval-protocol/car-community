import { useReviewQueue } from "@/hooks/use-registry";

/**
 * How many drafts wait for review, beside Reviews in the menu; nothing while none wait or it is unknown. The number is
 * shown, and read out as ", 2 waiting", so the link is named "Reviews, 2 waiting".
 */
export function ReviewCount() {
  const queue = useReviewQueue();
  const waiting = queue.total ?? queue.items.length;
  if (!waiting) return null;
  return (
    <>
      <span aria-hidden="true" className="ml-auto text-xs font-medium text-muted-foreground tabular-nums">
        {waiting}
      </span>
      <span className="sr-only">, {waiting} waiting</span>
    </>
  );
}
