import { Link } from "react-router";
import { FieldList } from "@/components/common/content/FieldList";
import { Section } from "@/components/common/layout/Section";
import { useAuthority } from "@/hooks/use-registry";
import { formatDate, sentenceList } from "@/lib/format";
import { authorityPath } from "@/lib/paths";
import { CLAIM } from "@/lib/registry-labels";
import { type AuthorityDescription, replacedBy, type VerificationClaim } from "@/services/registry.service";
import { AuthorityHeader } from "./AuthorityHeader";

function Replacement({ authorityId }: { authorityId: string }) {
  const replacement = useAuthority(authorityId);
  return (
    <p className="pt-2">
      <Link to={authorityPath(authorityId)} className="underline">
        Replaced by {replacement.data?.cad.name ?? authorityId}
      </Link>
    </p>
  );
}

/** A withdrawn authority: kept for reference, never offered for connection. */
export function WithdrawnAuthority({ description }: { description: AuthorityDescription }) {
  const authority = description.cad;
  const claims = (description.verification?.verifiedClaims ?? []).map((claim) => CLAIM[claim as VerificationClaim] ?? claim);
  const replacement = replacedBy(authority);
  return (
    <>
      <AuthorityHeader authority={authority} />
      <div className="flex max-w-[720px] flex-col gap-1 rounded-[10px] border border-border bg-muted p-5">
        <h2 className="heading-section">Withdrawn on {formatDate(authority.updatedAt ?? description.retrievedAt)}</h2>
        <p>This is no longer an active authority. Its record is kept for reference, and its identifier will not be reused.</p>
        {authority.status.statusDescription && <p className="text-muted-foreground">{authority.status.statusDescription}</p>}
        {replacement && <Replacement authorityId={replacement} />}
      </div>
      <Section title="Last published description">
        <FieldList
          fields={[
            { label: "Description", value: authority.description },
            { label: "Domain", value: authority.domains.map((domain) => domain.name).join(", ") },
            { label: "Publisher", value: authority.publisher?.name ?? "Not declared" },
            { label: "Endpoints", value: "No longer offered for connection" },
            { label: "Verified claims", value: claims.length ? sentenceList(claims) : "None" },
          ]}
        />
      </Section>
    </>
  );
}
