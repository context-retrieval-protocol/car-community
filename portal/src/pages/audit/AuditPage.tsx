import { useEffect, useState } from "react";
import { Pager } from "@/components/common/data/Pager";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuditPage } from "@/hooks/use-registry";
import { auditAction, auditActor, auditSubject } from "@/lib/audit-labels";
import { formatDateTime } from "@/lib/format";
import { useRegistryService } from "@/services/registry-context";
import { type AuditEvent, type AuditFilters, PAGE_SIZE } from "@/services/registry.service";

const COLUMNS: DataColumn<AuditEvent>[] = [
  { id: "when", header: "When", width: "22%", cell: (event) => formatDateTime(event.at) },
  { id: "who", header: "Who", width: "22%", cell: auditActor },
  { id: "action", header: "Action", width: "26%", cell: auditAction },
  { id: "on", header: "On", width: "30%", cell: (event) => <span className="[overflow-wrap:anywhere]">{auditSubject(event)}</span> },
];

const DAY_MS = 24 * 3600 * 1000;
const PERIODS = { "30d": { label: "Last 30 days", days: 30 }, "12m": { label: "Last 12 months", days: 365 } } as const;
type Period = keyof typeof PERIODS;

/** Waits until typing pauses before searching, so the log is not read on every keystroke. */
function useSettled(value: string, ms = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Audit log (the Audit board): every change, searchable and exportable; entries cannot be edited or deleted (F25). */
export function AuditPage() {
  useDocumentTitle("Audit log");
  const service = useRegistryService();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<AuditFilters["group"] | "">("");
  const [period, setPeriod] = useState<Period>("30d");
  // The period starts when the page opens, so paging through it reads one stable list.
  const [opened] = useState(() => Date.now());
  const q = useSettled(search.trim());
  const filters: AuditFilters = { ...(q ? { q } : {}), ...(group ? { group } : {}), from: new Date(opened - PERIODS[period].days * DAY_MS).toISOString() };
  // The cursors of the pages before the one shown; a change of filters starts again at the first page.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const filterKey = JSON.stringify(filters);
  const [shownFor, setShownFor] = useState(filterKey);
  if (shownFor !== filterKey) {
    setShownFor(filterKey);
    setCursors([undefined]);
  }
  const page = useAuditPage(filters, cursors.at(-1));
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<unknown>();

  const exportCsv = async () => {
    setExporting(true);
    setExportError(undefined);
    try {
      const csv = await service.exportAuditEvents(filters);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "audit-log.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(error);
    } finally {
      setExporting(false);
    }
  };

  const shownBefore = (cursors.length - 1) * PAGE_SIZE;
  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every change to this registry. Entries cannot be edited or deleted."
        actions={
          <Button type="button" variant="outline" onClick={() => void exportCsv()} disabled={exporting}>
            Export CSV
          </Button>
        }
      />
      {exportError !== undefined && <ProblemMessage error={exportError} />}
      <div className="flex flex-wrap gap-3">
        <Input type="search" aria-label="Search the log" placeholder="Search person or authority" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-[320px]" />
        <NativeSelect aria-label="Action" value={group} onChange={(e) => setGroup(e.target.value as AuditFilters["group"] | "")} className="w-auto">
          <option value="">All actions</option>
          <option value="published">Published</option>
          <option value="verified">Verified</option>
          <option value="access">Access</option>
        </NativeSelect>
        <NativeSelect aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as Period)} className="w-auto">
          {(Object.keys(PERIODS) as Period[]).map((p) => (
            <option key={p} value={p}>
              {PERIODS[p].label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {page.error ? (
        <ErrorState error={page.error} onRetry={() => void page.refetch()} />
      ) : page.isPending ? (
        <LoadingState label="Loading the audit log" />
      ) : (
        <>
          <DataTable label="Audit log" columns={COLUMNS} rows={page.data.items} rowKey={(event) => event.id} empty={<EmptyState title="No changes found" description="Nothing in this period matches." />} />
          <Pager
            shown={shownBefore + page.data.items.length}
            total={page.data.total}
            noun={["entry", "entries"]}
            onPrevious={cursors.length > 1 ? () => setCursors((c) => c.slice(0, -1)) : undefined}
            onNext={page.data.nextCursor ? () => setCursors((c) => [...c, page.data.nextCursor]) : undefined}
          />
        </>
      )}
    </>
  );
}
