import { Button } from "@/components/ui/button";
import { useSession, useSignOut } from "@/hooks/use-session";
import { ROLE_LABELS } from "@/lib/roles";
import { SignInButton } from "./SignInButton";

/**
 * The foot of the sidebar: who is signed in and with which role, as on the boards, and the way to sign in or out.
 * Shows nothing while the registry has no identity provider.
 */
export function SessionPanel() {
  const session = useSession();
  const signOut = useSignOut();
  const current = session.data;
  if (!current?.signInAvailable) return null;

  if (!current.signedIn) {
    return (
      <div className="px-2.5">
        <SignInButton className="w-full" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 px-2.5">
      <div className="min-w-0">
        <div className="truncate font-medium">{current.name ?? current.email ?? "Signed in"}</div>
        <div className="text-sm text-muted-foreground">{current.role ? ROLE_LABELS[current.role] : "No role yet"}</div>
      </div>
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
          Sign out
        </Button>
      </div>
      {signOut.isError && (
        <p role="alert" className="text-sm text-destructive">
          Signing out failed. Try again.
        </p>
      )}
    </div>
  );
}
