import { useState } from "react";
import { Link } from "react-router";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Breadcrumb } from "@/components/common/navigation/Breadcrumb";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { OperationBadge, RegistrationBadge } from "@/components/registry/AuthorityStatusBadges";
import { Button } from "@/components/ui/button";
import { useSession } from "@/hooks/use-session";
import { authoritiesPath, changePath } from "@/lib/paths";
import { hasRole, mayPublishUnder } from "@/lib/roles";
import { ChangeStatusDialog } from "./ChangeStatusDialog";
import { RecordVerificationDialog } from "./RecordVerificationDialog";
import type { Cad } from "@/services/registry.service";

/** Name, identifier and status of one authority, with the way back to the directory. */
export function AuthorityHeader({ authority }: { authority: Cad }) {
  const withdrawn = authority.status.registration === "withdrawn";
  const session = useSession();
  // Publishers of its namespace change an authority through a draft; a withdrawn one is never changed again (F15).
  const editable = !withdrawn && mayPublishUnder(session.data, authority.authorityId.split(":")[2] ?? "");
  // A suspended or pending authority is the operator's to change (decision 20).
  const administrator = hasRole(session.data?.role, "administrator");
  const statusChangeable = editable && (administrator || authority.status.registration === "active" || authority.status.registration === "deprecated");
  const [changingStatus, setChangingStatus] = useState(false);
  // Reviewers record verifications on any authority they can see, except a withdrawn one (F19).
  const verifier = !withdrawn && hasRole(session.data?.role, "reviewer");
  const [verifying, setVerifying] = useState(false);
  return (
    <>
      <div className="hidden md:block">
        <Breadcrumb parent={{ to: authoritiesPath(), label: "Authorities" }} current={authority.name} />
      </div>
      <Link to={authoritiesPath()} className="-my-3 flex min-h-11 items-center text-muted-foreground md:hidden">
        Authorities
      </Link>
      <PageHeader
        title={authority.name}
        identifier={authority.authorityId}
        titleClassName="max-md:text-[22px] max-md:leading-7"
        badges={
          <>
            <RegistrationBadge status={authority.status.registration} />
            {!withdrawn && <OperationBadge status={authority.status.operation} />}
            <StatusBadge label={`Version ${authority.version}`} className={withdrawn ? undefined : "max-md:hidden"} />
          </>
        }
        actions={
          editable || verifier ? (
            <>
              {verifier && (
                <Button type="button" variant="outline" onClick={() => setVerifying(true)}>
                  Record verification
                </Button>
              )}
              {statusChangeable && (
                <Button type="button" variant="outline" onClick={() => setChangingStatus(true)}>
                  Change status
                </Button>
              )}
              {editable && (
                <Button asChild variant="outline">
                  <Link to={changePath(authority.authorityId)}>Edit</Link>
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      {verifier && <RecordVerificationDialog authorityId={authority.authorityId} name={authority.name} open={verifying} onOpenChange={setVerifying} />}
      {statusChangeable && <ChangeStatusDialog authorityId={authority.authorityId} administrator={administrator} open={changingStatus} onOpenChange={setChangingStatus} />}
    </>
  );
}
