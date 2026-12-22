import { Link } from "react-router";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { SignInButton } from "@/components/common/layout/SignInButton";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { authoritiesPath } from "@/lib/paths";

/** Where the registry sends the browser when the identity provider's answer cannot be used. */
export function SignInFailedPage() {
  useDocumentTitle("Sign-in did not finish");
  return (
    <>
      <PageHeader
        title="Sign-in did not finish"
        description="The sign-in took too long, was used already or was refused by your identity provider. Nothing was changed."
      />
      <div className="flex flex-wrap gap-2">
        <SignInButton label="Sign in again" returnTo={authoritiesPath()} />
        <Button asChild variant="outline">
          <Link to={authoritiesPath()}>Back to authorities</Link>
        </Button>
      </div>
    </>
  );
}
