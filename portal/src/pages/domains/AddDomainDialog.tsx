import { type FormEvent, useId, useState } from "react";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSaveDomain } from "@/hooks/use-registry";

/** urn:car:domain:<name in lower case, words joined by hyphens>, as the example domains are named. */
export const suggestedDomainId = (name: string) => {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug ? `urn:car:domain:${slug}` : "";
};

/** Adds a domain (F26). Its identifier is permanent: authorities point at it. */
export function AddDomainDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const save = useSaveDomain();
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [idTouched, setIdTouched] = useState(false);
  const [description, setDescription] = useState("");
  const ids = { name: useId(), id: useId(), idHint: useId(), description: useId() };
  const identifier = idTouched ? id : suggestedDomainId(name);

  const close = (next: boolean) => {
    if (!next) {
      setName("");
      setId("");
      setIdTouched(false);
      setDescription("");
      save.reset();
    }
    onOpenChange(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutateAsync({ id: identifier.trim(), name: name.trim(), description: description.trim() }).then(() => close(false), () => undefined);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Add domain</DialogTitle>
            <DialogDescription>An area of information that authorities can declare.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.name} className="font-medium">
              Name
            </label>
            <Input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} required maxLength={256} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.id} className="font-medium">
              Identifier
            </label>
            <Input
              id={ids.id}
              value={identifier}
              onChange={(e) => {
                setIdTouched(true);
                setId(e.target.value);
              }}
              required
              className="text-code"
              aria-describedby={ids.idHint}
            />
            <span id={ids.idHint} className="text-[13px] leading-[18px] text-muted-foreground">
              A URI. It cannot change once authorities use it.
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.description} className="font-medium">
              Description
            </label>
            <Textarea id={ids.description} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} required maxLength={4096} />
          </div>
          {save.error && <ProblemMessage error={save.error} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Add domain
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
