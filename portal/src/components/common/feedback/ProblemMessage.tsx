import { ApiError } from "@/services/api-error";

/** Why the registry refused a change, said where the change was asked for (a form or a dialog). */
export function ProblemMessage({ error }: { error: unknown }) {
  const problem = error instanceof ApiError ? error.problem : undefined;
  return (
    <div role="alert" className="rounded-lg border border-destructive/40 px-3 py-2 text-sm">
      <div className="font-medium">{problem?.title ?? "The change was not made."}</div>
      {problem?.detail && <div className="text-muted-foreground">{problem.detail}</div>}
    </div>
  );
}
