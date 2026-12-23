import { type FormEvent, useId, useState } from "react";
import { CopyBox } from "@/components/common/content/CopyBox";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAddNamespace, useCheckNamespace } from "@/hooks/use-registry";
import { NAMESPACE_CHECK } from "@/lib/registry-labels";
import type { Namespace } from "@/services/registry.service";

export type ProveControlTarget = { kind: "new" } | { kind: "existing"; namespace: Namespace };

/**
 * Add namespace and Prove control (the NamespaceProof board): name a new namespace, then add its TXT record with
 * the DNS provider and check it. Opened on an existing namespace, it shows that namespace's record straight away.
 */
export function ProveControlDialog({ target, onClose }: { target: ProveControlTarget | undefined; onClose: () => void }) {
  const add = useAddNamespace();
  const check = useCheckNamespace();
  const [name, setName] = useState("");
  const [added, setAdded] = useState<Namespace | undefined>();
  const ids = { name: useId(), hint: useId() };
  const namespace = added ?? (target?.kind === "existing" ? target.namespace : undefined);
  const outcome = check.data?.lastCheckResult;

  const close = () => {
    setName("");
    setAdded(undefined);
    add.reset();
    check.reset();
    onClose();
  };

  const submitName = (event: FormEvent) => {
    event.preventDefault();
    add.mutate(name.trim(), { onSuccess: setAdded });
  };

  const runCheck = () => {
    if (!namespace) return;
    check.mutate(namespace.name, { onSuccess: (result) => result.state === "verified" && close() });
  };

  return (
    <Dialog open={target !== undefined} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        {!namespace ? (
          <form onSubmit={submitName} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Add namespace</DialogTitle>
              <DialogDescription>The domain name authorities will be registered under, as urn:car:&lt;namespace&gt;:&lt;name&gt;.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={ids.name} className="font-medium">
                Namespace
              </label>
              <Input
                id={ids.name}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoComplete="off"
                placeholder="legal.acme.example"
                aria-describedby={ids.hint}
              />
              <p id={ids.hint} className="text-sm text-muted-foreground">
                You will add a DNS record under this name to prove you control it.
              </p>
            </div>
            {add.error && <ProblemMessage error={add.error} />}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={add.isPending}>
                Add namespace
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>Prove control of {namespace.name}</DialogTitle>
              <DialogDescription>Add this TXT record with your DNS provider, then check it. Changes can take a few minutes to appear.</DialogDescription>
            </DialogHeader>
            {namespace.record && (
              <>
                <div className="flex flex-col gap-1.5">
                  <span className="font-medium">Record name</span>
                  <CopyBox value={namespace.record.name} label="Copy" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="font-medium">Value</span>
                  <CopyBox value={namespace.record.value} label="Copy" />
                </div>
              </>
            )}
            <p className="text-[13px] leading-[18px] text-muted-foreground">This proves who controls the name. It does not prove what an authority controls.</p>
            <div role="status" aria-live="polite">
              {outcome && outcome !== "found" && <p>{NAMESPACE_CHECK[outcome]}</p>}
            </div>
            {check.error && <ProblemMessage error={check.error} />}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Close
              </Button>
              <Button type="button" onClick={runCheck} disabled={check.isPending}>
                Check record
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
