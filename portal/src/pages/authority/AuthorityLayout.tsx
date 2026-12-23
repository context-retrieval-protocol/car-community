import { Outlet, useParams } from "react-router";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { TabsNav } from "@/components/common/navigation/TabsNav";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthority } from "@/hooks/use-registry";
import { authorityPath } from "@/lib/paths";
import { ApiError } from "@/services/api-error";
import { AuthorityHeader } from "./AuthorityHeader";
import { AuthorityNotFound } from "./AuthorityNotFound";
import { WithdrawnAuthority } from "./WithdrawnAuthority";

/** Loads one authority and frames its tabs. A withdrawn authority gets its own page; a missing or hidden one, not found. */
export function AuthorityLayout() {
  const { authorityId = "" } = useParams();
  const query = useAuthority(authorityId);
  useDocumentTitle(query.data?.cad.name ?? (query.error instanceof ApiError && query.error.isNotFound ? "Authority not found" : undefined));

  if (query.isPending) return <LoadingState label="Loading the authority" lines={5} />;
  if (query.error) {
    if (query.error instanceof ApiError && query.error.isNotFound) return <AuthorityNotFound authorityId={authorityId} />;
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  const description = query.data;
  const authority = description.cad;
  if (authority.status.registration === "withdrawn") return <WithdrawnAuthority description={description} />;

  return (
    <>
      <AuthorityHeader authority={authority} />
      <TabsNav
        label="Authority"
        tabs={[
          { to: authorityPath(authorityId), label: "Overview", end: true },
          { to: authorityPath(authorityId, "endpoints"), label: "Endpoints" },
          { to: authorityPath(authorityId, "semantic-model"), label: "Semantic model" },
          { to: authorityPath(authorityId, "history"), label: "History" },
          { to: authorityPath(authorityId, "description"), label: "Description (JSON)" },
        ]}
      />
      <Outlet context={description} />
    </>
  );
}
