import { Link } from "react-router";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { authoritiesPath } from "@/lib/paths";

/** Missing and hidden look the same, so the page never tells whether a hidden authority exists. */
export function AuthorityNotFound({ authorityId }: { authorityId: string }) {
  return (
    <>
      <PageHeader title="Authority not found" />
      <div className="flex max-w-[560px] flex-col gap-4">
        <p>There is no authority with this identifier that you can see. It may not exist, or it may be limited to certain groups.</p>
        <div className="text-code text-muted-foreground">{authorityId}</div>
        <div>
          <Button asChild variant="outline">
            <Link to={authoritiesPath()}>Back to authorities</Link>
          </Button>
        </div>
        <p className="text-small text-muted-foreground">If you expected to find it, ask the people who run this registry.</p>
      </div>
    </>
  );
}
