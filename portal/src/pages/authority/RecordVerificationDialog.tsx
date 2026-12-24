import { type FormEvent, useId, useState } from "react";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useRecordVerification } from "@/hooks/use-registry";
import { CLAIM } from "@/lib/registry-labels";
import type { VerificationClaim } from "@/services/registry.service";

/** The claims the board offers, in its order. */
const CLAIMS: VerificationClaim[] = ["authority-scope", "authority-identity", "publisher-identity", "endpoint-control"];

/**
 * Record verification (the Verification board): one claim, its basis and an optional expiry (F19). Recording a claim
 * again replaces the earlier record; a new version that changes what the claim is about drops it.
 */
export function RecordVerificationDialog({ authorityId, name, open, onOpenChange }: { authorityId: string; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const save = useRecordVerification();
  const [claim, setClaim] = useState<VerificationClaim>(CLAIMS[0] as VerificationClaim);
  const [basis, setBasis] = useState("");
  const [expires, setExpires] = useState("");
  const ids = { claim: useId(), basis: useId(), basisHint: useId(), expires: useId() };

  const close = (next: boolean) => {
    if (!next) {
      setClaim(CLAIMS[0] as VerificationClaim);
      setBasis("");
      setExpires("");
      save.reset();
    }
    onOpenChange(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = { claim, basis: basis.trim(), ...(expires ? { expiresAt: `${expires}T00:00:00Z` } : {}) };
    // Closes when the request has finished, even if the page re-renders meanwhile; a refusal shows in the form.
    save.mutateAsync({ authorityId, input }).then(() => close(false), () => undefined);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Record verification</DialogTitle>
            <DialogDescription>{name}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.claim} className="font-medium">
              Claim
            </label>
            <NativeSelect id={ids.claim} value={claim} onChange={(e) => setClaim(e.target.value as VerificationClaim)}>
              {CLAIMS.map((c) => (
                <option key={c} value={c}>
                  {CLAIM[c]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.basis} className="font-medium">
              Basis
            </label>
            <Textarea id={ids.basis} rows={3} value={basis} onChange={(e) => setBasis(e.target.value)} required maxLength={2000} aria-describedby={ids.basisHint} />
            <span id={ids.basisHint} className="text-[13px] leading-[18px] text-muted-foreground">
              Shown to everyone who can see this authority.
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.expires} className="font-medium">
              Expires
            </label>
            <Input id={ids.expires} type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
          </div>
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            This records that one claim was checked. It says nothing about the quality or completeness of the authority’s information.
          </p>
          {save.error && <ProblemMessage error={save.error} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !basis.trim()}>
              Record verification
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
