import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api-error";

/** A request failed: what the registry said, and a retry. Never shown as an empty result. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const problem = error instanceof ApiError ? error.problem : undefined;
  const title = problem?.title ?? "Something went wrong.";
  const detail = problem?.detail ?? "The page could not be loaded.";
  return (
    <div role="alert" className="flex max-w-[560px] flex-col gap-3 rounded-[10px] border border-border p-5">
      <div>
        <div className="font-medium">{title}</div>
        <div className="text-muted-foreground">{detail}</div>
      </div>
      {onRetry && (
        <div>
          <Button type="button" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
