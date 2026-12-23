import { useState } from "react";
import { FieldList } from "@/components/common/content/FieldList";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { ListFooter } from "@/components/common/data/ListFooter";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Section } from "@/components/common/layout/Section";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useRoleAssignments } from "@/hooks/use-registry";
import { countOf } from "@/lib/format";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLES } from "@/lib/roles";
import type { RoleAssignment } from "@/services/registry.service";
import { AssignRoleDialog } from "./AssignRoleDialog";
import { RemoveRoleDialog } from "./RemoveRoleDialog";

function columns(onRemove: (assignment: RoleAssignment) => void): DataColumn<RoleAssignment>[] {
  return [
    { id: "group", header: "Group", width: "36%", cell: (a) => a.group },
    { id: "role", header: "Role", width: "22%", cell: (a) => ROLE_LABELS[a.role] },
    { id: "applies", header: "Applies to", width: "28%", cell: (a) => a.namespace ?? "Whole registry" },
    {
      id: "actions",
      header: "",
      width: "14%",
      cell: (a) => (
        <Button type="button" variant="outline" size="sm" className="-my-1" onClick={() => onRemove(a)} aria-label={`Remove ${ROLE_LABELS[a.role]} from ${a.group}`}>
          Remove
        </Button>
      ),
    },
  ];
}

/** Access: which groups from the identity provider hold which role (F23, F24). Administrators only. */
export function AccessPage() {
  useDocumentTitle("Access");
  const assignments = useRoleAssignments();
  const [assigning, setAssigning] = useState(false);
  const [removing, setRemoving] = useState<RoleAssignment | undefined>();

  return (
    <>
      <PageHeader
        title="Access"
        description="Roles come from groups in your identity provider. People are added and removed there."
        actions={
          <Button type="button" onClick={() => setAssigning(true)}>
            Assign a role
          </Button>
        }
      />
      {assignments.error ? (
        <ErrorState error={assignments.error} onRetry={assignments.refetch} />
      ) : assignments.isPending ? (
        <LoadingState label="Loading role assignments" />
      ) : (
        <>
          <DataTable
            label="Role assignments"
            columns={columns(setRemoving)}
            rows={assignments.items}
            rowKey={(a) => a.id}
            empty={<EmptyState title="No roles assigned yet" description="Give a group from your identity provider a role." />}
          />
          <ListFooter
            count={countOf(assignments.total ?? assignments.items.length, "assignment", "assignments")}
            completeness={assignments.completeness}
            hasMore={assignments.hasMore}
            isLoadingMore={assignments.isLoadingMore}
            onLoadMore={assignments.loadMore}
          />
        </>
      )}
      <Section title="What each role can do">
        <FieldList fields={ROLES.map((role) => ({ label: ROLE_LABELS[role], value: ROLE_DESCRIPTIONS[role] }))} />
      </Section>
      <AssignRoleDialog open={assigning} onOpenChange={setAssigning} />
      <RemoveRoleDialog assignment={removing} onClose={() => setRemoving(undefined)} />
    </>
  );
}
