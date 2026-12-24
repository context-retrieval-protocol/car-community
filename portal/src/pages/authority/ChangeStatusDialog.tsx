import { type FormEvent, useId, useState } from "react";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useAuthorityForChange, useRegistered, useSetStatus } from "@/hooks/use-registry";
import { OPERATION, REGISTRATION } from "@/lib/registry-labels";
import { type Cad, type OperationStatus, type RegistrationStatus, replacedBy } from "@/services/registry.service";

/** What a publisher chooses; administrators may also suspend (decision 20). */
const PUBLISHER_STATES: RegistrationStatus[] = ["active", "deprecated", "withdrawn"];
const ADMINISTRATOR_STATES: RegistrationStatus[] = ["active", "deprecated", "suspended", "withdrawn"];
const AVAILABILITY: OperationStatus[] = ["available", "unavailable", "degraded"];
const NEEDS_REASON: RegistrationStatus[] = ["suspended", "withdrawn"];

const plannedWithdrawal = (cad: Cad): string => {
  const value = (cad.extensions as Record<string, unknown> | undefined)?.["car:plannedWithdrawal"];
  return typeof value === "string" ? value : "";
};

/**
 * Change status (the Status board): registration status, availability, a replacement and a planned withdrawal date,
 * and the reason shown to agents and people (F15, F16). It starts from the authority as read now, with its ETag, so
 * a change someone made meanwhile is never overwritten.
 */
export function ChangeStatusDialog({ authorityId, administrator, open, onOpenChange }: { authorityId: string; administrator: boolean; open: boolean; onOpenChange: (open: boolean) => void }) {
  const current = useAuthorityForChange(authorityId, open);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {current.error ? (
          <ErrorState error={current.error} onRetry={() => void current.refetch()} />
        ) : current.isPending ? (
          <LoadingState label="Loading the status" />
        ) : (
          <StatusForm key={current.data.etag} cad={current.data.description.cad} etag={current.data.etag} administrator={administrator} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function StatusForm({ cad, etag, administrator, onDone }: { cad: Cad; etag: string; administrator: boolean; onDone: () => void }) {
  const save = useSetStatus();
  const others = useRegistered(undefined);
  const [registration, setRegistration] = useState<RegistrationStatus>(cad.status.registration);
  const [operation, setOperation] = useState<OperationStatus>(cad.status.operation);
  const [replacement, setReplacement] = useState(replacedBy(cad) ?? "");
  const [planned, setPlanned] = useState(plannedWithdrawal(cad));
  const [reason, setReason] = useState(cad.status.statusDescription ?? "");
  const [reasonMissing, setReasonMissing] = useState(false);
  const ids = { registration: useId(), operation: useId(), help: useId(), replacement: useId(), planned: useId(), reason: useId(), reasonHint: useId() };

  const states = administrator ? ADMINISTRATOR_STATES : PUBLISHER_STATES;
  const withdrawing = registration === "withdrawn";
  const namesReplacement = registration === "deprecated" || withdrawing;
  const candidates = others.items.filter((r) => r.authorityId !== cad.authorityId && r.cad.status.registration !== "withdrawn");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (NEEDS_REASON.includes(registration) && !reason.trim()) {
      setReasonMissing(true);
      return;
    }
    const input = {
      registration,
      operation: withdrawing ? ("unavailable" as const) : operation,
      ...(reason.trim() ? { statusDescription: reason.trim() } : {}),
      ...(namesReplacement && replacement ? { replacedBy: replacement } : {}),
      ...(registration === "deprecated" && planned ? { plannedWithdrawal: planned } : {}),
    };
    // Closes when the request has finished, even if the page re-renders meanwhile; a refusal shows in the form.
    save.mutateAsync({ authorityId: cad.authorityId, etag, input }).then(onDone, () => undefined);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Change status</DialogTitle>
        <DialogDescription>{cad.name}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.registration} className="font-medium">
          Registration
        </label>
        <NativeSelect id={ids.registration} value={registration} onChange={(e) => setRegistration(e.target.value as RegistrationStatus)} aria-describedby={ids.help}>
          {[...new Set([cad.status.registration, ...states])].map((state) => (
            <option key={state} value={state} disabled={!states.includes(state)}>
              {REGISTRATION[state].label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.operation} className="font-medium">
          Availability
        </label>
        <NativeSelect id={ids.operation} value={withdrawing ? "unavailable" : operation} onChange={(e) => setOperation(e.target.value as OperationStatus)} disabled={withdrawing}>
          {[...new Set([cad.status.operation, ...AVAILABILITY])].map((state) => (
            <option key={state} value={state} disabled={!AVAILABILITY.includes(state)}>
              {OPERATION[state].label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <p id={ids.help} className="text-[13px] leading-[18px] text-muted-foreground">
        Deprecated authorities stay discoverable and are clearly marked. Withdrawal is permanent and removes the endpoints.
      </p>
      {namesReplacement && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.replacement} className="font-medium">
            Replaced by
          </label>
          <NativeSelect id={ids.replacement} value={replacement} onChange={(e) => setReplacement(e.target.value)}>
            <option value="">No replacement</option>
            {candidates.map((r) => (
              <option key={r.authorityId} value={r.authorityId}>
                {r.cad.name}
              </option>
            ))}
            {replacement && !candidates.some((r) => r.authorityId === replacement) && <option value={replacement}>{replacement}</option>}
          </NativeSelect>
        </div>
      )}
      {registration === "deprecated" && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.planned} className="font-medium">
            Planned withdrawal date
          </label>
          <Input id={ids.planned} type="date" value={planned} onChange={(e) => setPlanned(e.target.value)} />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.reason} className="font-medium">
          Reason
        </label>
        <Textarea
          id={ids.reason}
          rows={3}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setReasonMissing(false);
          }}
          aria-invalid={reasonMissing || undefined}
          aria-describedby={ids.reasonHint}
        />
        <span id={ids.reasonHint} className={`text-[13px] leading-[18px] ${reasonMissing ? "text-destructive" : "text-muted-foreground"}`}>
          {reasonMissing ? `Say why the authority is ${REGISTRATION[registration].label.toLowerCase()}.` : "Shown to agents and people."}
        </span>
      </div>
      {save.error && <ProblemMessage error={save.error} />}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          Change status
        </Button>
      </DialogFooter>
    </form>
  );
}
