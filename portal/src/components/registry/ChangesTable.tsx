import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { changeField, changeValue } from "@/lib/cad-changes";
import type { Change } from "@/services/registry.service";

function Value({ change, side }: { change: Change; side: "before" | "after" }) {
  const lines = changeValue(change, side);
  if (!lines.length) return <span className="text-muted-foreground">None</span>;
  return (
    <span className="flex flex-col gap-0.5 [overflow-wrap:anywhere]">
      {lines.map((line, i) => (
        <span key={`${i}-${line.text}`} className={line.note ? "text-[13px] leading-[18px] text-muted-foreground" : undefined}>
          {line.text}
        </span>
      ))}
    </span>
  );
}

const COLUMNS: DataColumn<Change>[] = [
  { id: "field", header: "Field", width: "24%", cell: (change) => changeField(change.path) },
  { id: "before", header: "Before", width: "38%", cell: (change) => <Value change={change} side="before" /> },
  { id: "after", header: "After", width: "38%", cell: (change) => <Value change={change} side="after" /> },
];

/** Field, before and after: what a draft or a version changes (F14). Used by Review a change and History. */
export function ChangesTable({ changes, label, empty = "Nothing changed." }: { changes: Change[]; label: string; empty?: string }) {
  return <DataTable label={label} columns={COLUMNS} rows={changes} rowKey={(change) => change.path} minWidth={560} empty={empty} />;
}
