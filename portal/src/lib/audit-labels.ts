import { CLAIM, REGISTRATION } from "@/lib/registry-labels";
import { isRole, ROLE_LABELS } from "@/lib/roles";
import type { AuditEvent, VerificationClaim } from "@/services/registry.service";

type Detail = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : undefined);

/** What a change was, in the Audit log's words ("Published version 3"); an action this portal does not know reads as its code. */
export function auditAction(event: { action: string; detail?: unknown }): string {
  const detail = (event.detail ?? {}) as Detail;
  const version = text(detail.version);
  switch (event.action) {
    case "draft.created":
      return "Started a draft";
    case "draft.saved":
      return "Saved draft";
    case "draft.discarded":
      return "Discarded draft";
    case "draft.submitted":
      return "Submitted for review";
    case "draft.returned":
      return "Returned draft";
    case "authority.published":
      return version ? `Published version ${version}` : "Published";
    case "authority.imported":
      return version ? `Imported version ${version}` : "Imported";
    case "authority.status-changed": {
      const to = (detail.to ?? {}) as Detail;
      const from = (detail.from ?? {}) as Detail;
      const registration = text(to.registration);
      if (registration && registration !== text(from.registration) && registration in REGISTRATION) {
        return registration === "active" ? "Reinstated" : `Marked ${REGISTRATION[registration as keyof typeof REGISTRATION].label.toLowerCase()}`;
      }
      return "Changed availability";
    }
    case "verification.recorded": {
      const claim = text(detail.claim) as VerificationClaim | undefined;
      return claim && claim in CLAIM ? `Verified ${CLAIM[claim].toLowerCase()}` : "Recorded a verification";
    }
    case "verification.revoked":
      return "Revoked a verification";
    case "role.assigned": {
      const role = detail.role;
      return isRole(role) ? `Granted ${ROLE_LABELS[role]}` : "Granted a role";
    }
    case "role.removed":
      return "Removed a role";
    case "namespace.added":
      return "Added namespace";
    case "namespace.checked":
      return "Checked namespace";
    case "domain.saved":
    case "domain.imported":
      return "Saved domain";
    case "settings.changed":
      return "Changed settings";
    case "alert.namespace-failed":
      return "Namespace failed its daily check";
    default:
      return event.action;
  }
}

/** Who made a change: their name as kept with it, "Registry" for the registry's own work, else the subject. */
export function auditActor(event: Pick<AuditEvent, "actor" | "actorName">): string {
  if (event.actorName && !event.actor.startsWith("system:")) return event.actorName;
  return event.actor.startsWith("system:") ? "Registry" : event.actor;
}

/** What a change was on: the authority's name when the registry gave it, else its subject. */
export function auditSubject(event: Pick<AuditEvent, "subject" | "subjectName">): string {
  return event.subjectName ?? event.subject;
}
