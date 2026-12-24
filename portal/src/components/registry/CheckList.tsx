import { Check, X } from "lucide-react";
import { formatTime } from "@/lib/format";
import { checkTitle } from "@/lib/registry-labels";
import type { CheckReport, CheckResult } from "@/services/registry.service";

const CHECKS: CheckResult["check"][] = ["schema", "identifier", "namespace", "endpoint", "selector", "overlap"];

/**
 * The six draft checks in a card, each passed or not with what failed: "Before you submit" on the Register page,
 * "Checks" on Review a change. A check the report does not mention as failed counts as passed.
 */
export function CheckList({ title, report, namespace, checkedAt, empty }: { title: string; report: CheckReport | undefined; namespace: string; checkedAt?: string; empty: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-[10px] border border-border bg-card p-5">
      <h2 className="heading-section">{title}</h2>
      {!report ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0" aria-live="polite">
          {CHECKS.map((name) => {
            const failures = report.checks.filter((c) => c.check === name && !c.passed);
            return (
              <li key={name} className="flex gap-2">
                <span className={`flex pt-0.5 ${failures.length ? "text-destructive" : "text-good"}`}>
                  {failures.length ? <X className="size-4" aria-label="Not yet" /> : <Check className="size-4" aria-label="Passed" />}
                </span>
                <span>
                  {checkTitle(name, namespace)}
                  {failures.map((f) => (
                    <span key={`${f.path}-${f.message}`} className="block text-[13px] leading-[18px] text-muted-foreground">
                      {f.message}
                    </span>
                  ))}
                  {name === "endpoint" && checkedAt && <span className="block text-[13px] leading-[18px] text-muted-foreground">Last tried {formatTime(checkedAt)}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
