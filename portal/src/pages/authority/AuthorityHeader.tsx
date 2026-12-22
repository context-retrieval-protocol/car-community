import { Link } from "react-router";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Breadcrumb } from "@/components/common/navigation/Breadcrumb";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { OperationBadge, RegistrationBadge } from "@/components/registry/AuthorityStatusBadges";
import { authoritiesPath } from "@/lib/paths";
import type { Cad } from "@/services/registry.service";

/** Name, identifier and status of one authority, with the way back to the directory. */
export function AuthorityHeader({ authority }: { authority: Cad }) {
  const withdrawn = authority.status.registration === "withdrawn";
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
      />
    </>
  );
}
