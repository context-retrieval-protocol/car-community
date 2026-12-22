import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder lines while a request is under way. */
export function LoadingState({ label = "Loading", lines = 3 }: { label?: string; lines?: number }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-3">
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className="h-5 w-full max-w-[720px]" />
      ))}
    </div>
  );
}
