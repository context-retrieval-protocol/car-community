import type { ReactNode } from "react";

/** Says that nothing is here and what to do about it. */
export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <div>
        <div className="font-medium">{title}</div>
        {description && <div className="text-muted-foreground">{description}</div>}
      </div>
      {action}
    </div>
  );
}
