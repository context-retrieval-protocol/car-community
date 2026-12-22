import { createColumnHelper, type RowData, tableFeatures, useTable } from "@tanstack/react-table";
import { type ReactNode, useMemo } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableRowHeader } from "@/components/ui/table";

export interface DataColumn<T extends RowData> {
  id: string;
  header: string;
  /** A share of the table's width, as on the boards ("42%"). */
  width?: string;
  cell: (row: T) => ReactNode;
}

interface DataTableProps<T extends RowData> {
  columns: DataColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Below this width the table scrolls sideways instead of squeezing. */
  minWidth?: number;
  /** Shown under the header when there are no rows. */
  empty?: ReactNode;
  /** Names the table, and its scroll area for keyboard users who scroll it sideways. */
  label: string;
}

const features = tableFeatures({});

/** A list in a card (shadcn Table driven by TanStack Table). The first column names the row; the registry pages, so this table never pages itself. */
export function DataTable<T extends RowData>({ columns, rows, rowKey, minWidth = 720, empty, label }: DataTableProps<T>) {
  const tableColumns = useMemo(() => {
    const helper = createColumnHelper<typeof features, T>();
    return helper.columns(columns.map((column) => helper.display({ id: column.id, header: column.header, cell: ({ row }) => column.cell(row.original) })));
  }, [columns]);
  const table = useTable({ features, columns: tableColumns, data: rows, getRowId: (row) => rowKey(row) });
  const widths = new Map(columns.map((column) => [column.id, column.width]));

  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto rounded-[10px] border border-border bg-card">
      <Table aria-label={label} style={{ minWidth }}>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="hover:[&>th]:bg-transparent">
              {group.headers.map((header) => (
                <TableHead key={header.id} scope="col" style={{ width: widths.get(header.column.id) }}>
                  <table.FlexRender header={header} />
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id}>
              {row.getAllCells().map((cell, index) => {
                const Cell = index === 0 ? TableRowHeader : TableCell;
                return (
                  <Cell key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </Cell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length === 0 && empty}
    </div>
  );
}
