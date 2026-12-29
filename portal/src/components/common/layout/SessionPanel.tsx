import { useState } from "react";
import { FieldList, type FieldItem } from "@/components/common/content/FieldList";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useSession, useSignOut } from "@/hooks/use-session";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/roles";
import type { PortalSession } from "@/services/session.service";
import { SignInButton } from "./SignInButton";

/**
 * The foot of the sidebar: who is signed in and with which role, as on the boards, and the way to sign in or out.
 * The name and role open the Account panel. Shows nothing while the registry has no identity provider.
 */
export function SessionPanel() {
  const session = useSession();
  const signOut = useSignOut();
  const [accountOpen, setAccountOpen] = useState(false);
  const current = session.data;
  if (!current?.signInAvailable) return null;

  if (!current.signedIn) {
    return (
      <div className="px-2.5">
        <SignInButton className="w-full" />
      </div>
    );
  }
  const signingOutFailed = signOut.isError && (
    <p role="alert" className="text-sm text-destructive">
      Signing out failed. Try again.
    </p>
  );
  return (
    <div className="flex flex-col gap-2 px-2.5">
      <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
        <DialogTrigger asChild>
          <button type="button" className="min-w-0 rounded-lg text-left hover:underline">
            <div className="truncate font-medium">{current.name ?? current.email ?? "Signed in"}</div>
            <div className="text-sm text-muted-foreground">{current.role ? ROLE_LABELS[current.role] : "No role yet"}</div>
          </button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Account</DialogTitle>
            <DialogDescription>Who you are signed in as on this registry, and where your role comes from.</DialogDescription>
          </DialogHeader>
          <FieldList fields={accountFields(current)} />
          {signingOutFailed}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
              Sign out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
          Sign out
        </Button>
      </div>
      {signingOutFailed}
    </div>
  );
}

/** The Account panel's rows; a row the registry gives nothing for is left out. */
function accountFields(session: PortalSession): FieldItem[] {
  const fields: FieldItem[] = [];
  if (session.name) fields.push({ label: "Name", value: session.name });
  if (session.email) fields.push({ label: "Email", value: session.email });
  if (session.organization) fields.push({ label: "Organization", value: session.organization });
  fields.push({ label: "Role", value: <RoleValue session={session} /> });
  if (session.provider) fields.push({ label: "Signed in with", value: session.provider });
  if (session.signedInAt) fields.push({ label: "Signed in", value: formatDateTime(session.signedInAt) });
  if (session.expiresAt) fields.push({ label: "Session ends", value: formatDateTime(session.expiresAt) });
  return fields;
}

/** The role shown in the sidebar, each group that gives it, and the namespaces the person publishes under. */
function RoleValue({ session }: { session: PortalSession }) {
  const role = session.role;
  if (!role) return <>No role yet</>;
  const from = session.roleGrants.filter((grant) => grant.role === role);
  return (
    <div className="flex flex-col gap-1">
      <span>{ROLE_LABELS[role]}</span>
      {from.map((grant) => (
        <span key={`${grant.group} ${grant.namespace ?? ""}`} className="text-sm text-muted-foreground">
          from the group {grant.group}
          {grant.namespace ? `, for ${grant.namespace}` : ""}
        </span>
      ))}
      {session.namespaces.length > 0 && (
        <span className="text-sm text-muted-foreground">Publishes under {session.namespaces.join(", ")}</span>
      )}
    </div>
  );
}
