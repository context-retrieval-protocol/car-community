import type { ReactNode } from "react";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { useSession } from "@/hooks/use-session";
import { hasRole, ROLE_LABELS, type Role } from "@/lib/roles";
import { PageHeader } from "./PageHeader";
import { SignInButton } from "./SignInButton";

/**
 * A page for one role and above. The menu already hides it from everyone else; someone who opens its address anyway
 * is asked to sign in, or told which role it needs. The registry refuses the page's operations on its own as well.
 */
export function RequireRole({ minimum, title, children }: { minimum: Role; title: string; children: ReactNode }) {
  const session = useSession();
  if (session.error) return <ErrorState error={session.error} onRetry={() => void session.refetch()} />;
  if (session.isPending) return <LoadingState label="Checking your access" />;
  if (hasRole(session.data.role, minimum)) return <>{children}</>;

  const needs = `${title} needs the ${ROLE_LABELS[minimum]} role.`;
  if (!session.data.signedIn && session.data.signInAvailable) {
    return (
      <>
        <PageHeader title="Sign in to continue" description={`${needs} Sign in with your organization's account.`} />
        <div>
          <SignInButton />
        </div>
      </>
    );
  }
  return (
    <PageHeader
      title="No access"
      description={`${needs} Ask an administrator to give one of your groups this role.`}
    />
  );
}
