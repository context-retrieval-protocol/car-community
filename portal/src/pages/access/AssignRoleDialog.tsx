import { type FormEvent, useId, useState } from "react";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useAssignRole } from "@/hooks/use-registry";
import { type Role, ROLE_LABELS, ROLES } from "@/lib/roles";

/** Gives a group a role; a publisher role names the one namespace it applies to (F24). */
export function AssignRoleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const assign = useAssignRole();
  const [group, setGroup] = useState("");
  const [role, setRole] = useState<Role>("reader");
  const [namespace, setNamespace] = useState("");
  const ids = { group: useId(), role: useId(), namespace: useId(), namespaceHint: useId() };
  const isPublisher = role === "publisher";

  const close = (next: boolean) => {
    if (!next) {
      setGroup("");
      setRole("reader");
      setNamespace("");
      assign.reset();
    }
    onOpenChange(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = { group: group.trim(), role, ...(isPublisher ? { namespace: namespace.trim() } : {}) };
    assign.mutate(input, { onSuccess: () => close(false) });
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Assign a role</DialogTitle>
            <DialogDescription>Everyone in the group holds the role. Use the group's name as your identity provider sends it.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.group} className="font-medium">
              Group
            </label>
            <Input id={ids.group} value={group} onChange={(e) => setGroup(e.target.value)} required autoComplete="off" />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.role} className="font-medium">
              Role
            </label>
            <NativeSelect id={ids.role} value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </NativeSelect>
          </div>
          {isPublisher && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={ids.namespace} className="font-medium">
                Namespace
              </label>
              <Input
                id={ids.namespace}
                value={namespace}
                onChange={(e) => setNamespace(e.target.value)}
                required
                autoComplete="off"
                placeholder="acme.example"
                aria-describedby={ids.namespaceHint}
              />
              <p id={ids.namespaceHint} className="text-sm text-muted-foreground">
                Publishers may publish under this namespace only.
              </p>
            </div>
          )}
          {assign.error && <ProblemMessage error={assign.error} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={assign.isPending}>
              Assign
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
