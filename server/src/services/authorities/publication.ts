import type { Prisma } from "../../generated/prisma/client.js";
import { changedFields } from "../../lib/cad-diff.js";
import { claimsTouched } from "./claim-fields.js";
import type { DbClient } from "../../lib/db.js";
import type { AuthorityRepository, AuthorityWriter, StatusChange } from "../../repositories/authority.repository.js";
import { namespaceOf, type VisibilityLevel } from "../../repositories/draft.repository.js";

export interface PublicationInput {
  authorityId: string;
  /** A declared CAD (without the fields only the registry writes), already checked. */
  cad: Record<string, unknown>;
  visibilityLevel: VisibilityLevel;
  visibilityGroups: string[];
  publishedBy: string;
  /** The publisher's name, kept with the version (decision 19). */
  publishedByName?: string;
  /** The registration and operational status a new authority starts with; active and available unless given. */
  initialStatus?: StatusChange;
}

export interface PublicationOutcome {
  /** The version now current: the new one, or the current one when the CAD did not change. */
  version: number;
  created: boolean;
  changedFields: string[];
  visibilityChanged: boolean;
  /** Claims whose verification the new version dropped, since it changed what they are about (F21). */
  droppedClaims: string[];
  /** The row id of the authority. */
  ref: string;
}

/**
 * Publication (F14), the one place a CAD becomes a published version: a new authority gets version 1; a changed CAD
 * gets the next whole number, and earlier versions stay as they were. A CAD with no change publishes nothing. A new
 * version drops the verifications of the claims it changed (F21).
 * Visibility is kept with the authority, not with a version. It runs inside the caller's transaction.
 */
export class Publication {
  constructor(
    private readonly authorities: AuthorityRepository,
    private readonly writer: AuthorityWriter,
    /** This registry, recorded as the origin of what it publishes. */
    private readonly registryId: string,
  ) {}

  /** The version a publication of this authority would assign now (1 for a new one). */
  async nextVersion(authorityId: string, tx?: DbClient): Promise<number> {
    const current = await (tx ? this.authorities.in(tx) : this.authorities).find(authorityId);
    return (current?.currentVersion ?? 0) + 1;
  }

  /** False when publishing would change neither the CAD nor the visibility of the authority as it stands. */
  async wouldChange(input: Pick<PublicationInput, "authorityId" | "cad" | "visibilityLevel" | "visibilityGroups">): Promise<boolean> {
    const existing = await this.authorities.find(input.authorityId);
    if (!existing) return true;
    return changedFields(existing.cad, input.cad).length > 0 || Publication.visibilityDiffers(existing, input);
  }

  private static visibilityDiffers(existing: Pick<PublicationInput, "visibilityLevel" | "visibilityGroups">, input: Pick<PublicationInput, "visibilityLevel" | "visibilityGroups">): boolean {
    return existing.visibilityLevel !== input.visibilityLevel || existing.visibilityGroups.join() !== input.visibilityGroups.join();
  }

  async publish(tx: DbClient, input: PublicationInput): Promise<PublicationOutcome> {
    const writer = this.writer.in(tx);
    const { authorityId, visibilityLevel, visibilityGroups, publishedBy, publishedByName } = input;
    const cad = input.cad as Prisma.InputJsonObject;
    const existing = await this.authorities.in(tx).find(authorityId);
    if (!existing) {
      const status = input.initialStatus ?? { registration: "active", operation: "available", statusReason: null, replacedBy: null };
      const ref = await writer.create({
        authorityId,
        namespace: namespaceOf(authorityId),
        registration: status.registration,
        operation: status.operation,
        statusReason: status.statusReason ?? undefined,
        replacedBy: status.replacedBy ?? undefined,
        visibilityLevel,
        visibilityGroups,
        originRegistry: this.registryId,
        cad,
        publishedBy,
        ...(publishedByName ? { publishedByName } : {}),
      });
      return { version: 1, created: true, changedFields: [], visibilityChanged: false, droppedClaims: [], ref };
    }
    const fields = changedFields(existing.cad, input.cad);
    const version = fields.length ? existing.currentVersion + 1 : existing.currentVersion;
    let droppedClaims: string[] = [];
    if (fields.length) {
      await writer.publish(existing.ref, { version, cad, publishedBy, ...(publishedByName ? { publishedByName } : {}), changedFields: fields });
      droppedClaims = await writer.dropVerifications(existing.ref, claimsTouched(fields), "system:publication");
    }
    const visibilityChanged = Publication.visibilityDiffers(existing, input);
    if (visibilityChanged) await writer.setVisibility(existing.ref, visibilityLevel, visibilityGroups);
    return { version, created: false, changedFields: fields, visibilityChanged, droppedClaims, ref: existing.ref };
  }
}
