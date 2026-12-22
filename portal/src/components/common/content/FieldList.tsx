import type { ReactNode } from "react";

export interface FieldItem {
  label: string;
  value: ReactNode;
}

/** Labels and values in two columns (a description list). */
export function FieldList({ fields }: { fields: FieldItem[] }) {
  return (
    <dl className="m-0 grid grid-cols-[minmax(120px,180px)_minmax(0,1fr)] gap-x-6 gap-y-3">
      {fields.map((field) => (
        <div key={field.label} className="contents">
          <dt className="text-muted-foreground">{field.label}</dt>
          <dd className="m-0 min-w-0 [overflow-wrap:anywhere]">{field.value}</dd>
        </div>
      ))}
    </dl>
  );
}
