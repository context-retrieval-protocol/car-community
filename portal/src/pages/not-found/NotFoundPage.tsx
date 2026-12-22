import { Link } from "react-router";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { authoritiesPath } from "@/lib/paths";

export function NotFoundPage() {
  useDocumentTitle("Page not found");
  return (
    <>
      <PageHeader title="Page not found" />
      <div className="flex max-w-[560px] flex-col gap-4">
        <p>There is no page at this address.</p>
        <div>
          <Button asChild variant="outline">
            <Link to={authoritiesPath()}>Back to authorities</Link>
          </Button>
        </div>
      </div>
    </>
  );
}
