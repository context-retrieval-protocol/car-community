import { useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { useSessionService } from "@/services/session-context";

/** Leaves for the identity provider's sign-in page and comes back here (or to returnTo). */
export function SignInButton({ returnTo, label = "Sign in", className }: { returnTo?: string; label?: string; className?: string }) {
  const service = useSessionService();
  const { pathname, search } = useLocation();
  return (
    <Button asChild variant="outline" className={className}>
      <a href={service.signInHref(returnTo ?? `${pathname}${search}`)}>{label}</a>
    </Button>
  );
}
