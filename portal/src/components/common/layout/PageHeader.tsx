import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  /** A stable identifier shown in code type under the title. */
  identifier?: string;
  badges?: ReactNode;
  actions?: ReactNode;
  /** Extra classes for the title, such as the smaller phone title of an authority. */
  titleClassName?: string;
}

/** The title block every page starts with; actions sit to the right and wrap below on narrow screens. */
export function PageHeader({ title, description, identifier, badges, actions, titleClassName }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex max-w-[720px] min-w-0 flex-col gap-1">
        <h1 className={cn("heading-page", titleClassName)}>{title}</h1>
        {identifier && <div className="text-code text-muted-foreground">{identifier}</div>}
        {description && <p className="text-muted-foreground">{description}</p>}
        {badges && <div className="flex flex-wrap gap-1.5 pt-2">{badges}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
