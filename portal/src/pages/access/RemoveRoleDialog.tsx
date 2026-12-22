import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRemoveRole } from "@/hooks/use-registry";
import { ROLE_LABELS } from "@/lib/roles";
import type { RoleAssignment } from "@/services/registry.service";

/** Asks before taking a role from a group; the registry refuses to remove the last administrator group. */
export function RemoveRoleDialog({ assignment, onClose }: { assignment: RoleAssignment | undefined; onClose: () => void }) {
  const remove = useRemoveRole();
  const close = () => {
    remove.reset();
    onClose();
  };
  return (
    <Dialog open={assignment !== undefined} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        {assignment && (
          <>
            <DialogHeader>
              <DialogTitle>Remove this role?</DialogTitle>
              <DialogDescription>
                {assignment.group} loses the {ROLE_LABELS[assignment.role]} role
                {assignment.namespace ? ` for ${assignment.namespace}` : ""}. People in the group keep any role their other groups give them.
              </DialogDescription>
            </DialogHeader>
            {remove.error && <ProblemMessage error={remove.error} />}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(assignment.id, { onSuccess: close })}>
                Remove
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
