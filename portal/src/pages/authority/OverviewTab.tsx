import { Link } from "react-router";
import { CopyButton } from "@/components/common/content/CopyButton";
import { FieldList } from "@/components/common/content/FieldList";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { Section } from "@/components/common/layout/Section";
import { NotVerified, VerifiedMark } from "@/components/common/status/VerifiedMark";
import { formatDate } from "@/lib/format";
import { authoritiesPath } from "@/lib/paths";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { Button } from "@/components/ui/button";
import { useRegistryInfo, useRevokeVerification } from "@/hooks/use-registry";
import { useSession } from "@/hooks/use-session";
import { hasRole } from "@/lib/roles";
import { origin, visibility } from "@/lib/registry-labels";
import type { AuthorityDescription, Cad } from "@/services/registry.service";
import { type ClaimRow, claimRows } from "./claims";
import { useCurrentDescription } from "./use-authority-context";

/** Revokes one verification, for reviewers (F19); the claim then shows as not verified. */
function RevokeButton({ authorityId, row }: { authorityId: string; row: ClaimRow }) {
  const revoke = useRevokeVerification();
  if (!row.verification) return null;
  const verificationId = row.verification.id;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-2"
        disabled={revoke.isPending}
        aria-label={`Revoke the verification of ${row.label.toLowerCase()}`}
        onClick={() => revoke.mutate({ authorityId, verificationId })}
      >
        Revoke
      </Button>
      {revoke.error && <ProblemMessage error={revoke.error} />}
    </>
  );
}

function claimColumns(authorityId: string, reviewer: boolean): DataColumn<ClaimRow>[] {
  return [
    ...CLAIM_COLUMNS,
    {
      id: "verified",
      header: "Verified by this registry",
      width: "38%",
      cell: (row) =>
        row.verification ? (
          <>
            <VerifiedMark verifiedAt={row.verification.verifiedAt} basis={row.verification.basis} />
            {reviewer && <RevokeButton authorityId={authorityId} row={row} />}
          </>
        ) : (
          <NotVerified />
        ),
    },
  ];
}

/** The claim and what its publisher declares; claimColumns adds what this registry verified. */
const CLAIM_COLUMNS: DataColumn<ClaimRow>[] = [
  { id: "claim", header: "Claim", width: "20%", cell: (row) => row.label },
  { id: "declared", header: "Declared by the publisher", width: "42%", cell: (row) => (row.declared.code ? <span className="text-code">{row.declared.text}</span> : row.declared.text) },
];

function lines(values: string[] | undefined) {
  return (values ?? []).map((value, index) => (
    <span key={value}>
      {index > 0 && <br />}
      {value}
    </span>
  ));
}

/** A scope boundary as one line: "organization: Acme engineering". */
const boundary = (b: NonNullable<Cad["scope"]["boundaries"]>[number]) => `${b.dimension}: ${b.value}`;

function Desktop({ description }: { description: AuthorityDescription }) {
  const authority = description.cad;
  const registryId = useRegistryInfo().data?.registryId;
  const reviewer = hasRole(useSession().data?.role, "reviewer");
  return (
    <div className="hidden flex-col gap-6 md:flex">
      <Section title="About">
        <p className="max-w-[720px]">{authority.description}</p>
      </Section>
      <Section title="Scope">
        <FieldList
          fields={[
            { label: "Covers", value: authority.scope.description },
            { label: "Does not cover", value: lines(authority.scope.limitations) },
            ...(authority.scope.boundaries?.length ? [{ label: "Boundaries", value: lines(authority.scope.boundaries.map(boundary)) }] : []),
            {
              label: authority.domains.length === 1 ? "Domain" : "Domains",
              value: authority.domains.map((domain, index) => (
                <span key={domain.id}>
                  {index > 0 && ", "}
                  <Link to={authoritiesPath({ domain: domain.id })}>
                    {domain.name}
                  </Link>
                </span>
              )),
            },
          ]}
        />
      </Section>
      <Section title="Claims" description="Registration records what a publisher declares. Only the right-hand column has been checked.">
        <DataTable label="Claims" columns={claimColumns(authority.authorityId, reviewer)} rows={claimRows(description)} rowKey={(row) => row.claim} />
      </Section>
      <Section title="Registration">
        <FieldList
          fields={[
            { label: "Publisher", value: authority.publisher?.name ?? "Not declared" },
            { label: "Visible to", value: visibility(description.visibility) },
            { label: "Source", value: origin(description.sourceRegistry, registryId) },
            { label: "Last updated", value: formatDate(authority.updatedAt ?? description.retrievedAt) },
            ...(authority.documentation?.length
              ? [
                  {
                    label: "Documentation",
                    value: authority.documentation.map((doc, index) => (
                      <span key={doc.uri}>
                        {index > 0 && <br />}
                        <a href={doc.uri} rel="noreferrer">
                          {doc.title ?? doc.uri.replace(/^https?:\/\//, "")}
                        </a>
                      </span>
                    )),
                  },
                ]
              : []),
          ]}
        />
      </Section>
    </div>
  );
}

/** The phone board: scope, claims as a list, and the first endpoint to copy. */
function Phone({ description }: { description: AuthorityDescription }) {
  const authority = description.cad;
  const primary = authority.mcpEndpoints[0];
  return (
    <div className="flex flex-col gap-5 md:hidden">
      <section className="flex flex-col gap-2">
        <h2 className="heading-section">Scope</h2>
        <p>{authority.scope.description}</p>
        {(authority.scope.limitations ?? []).map((limitation) => (
          <p key={limitation} className="text-muted-foreground">
            {limitation}
          </p>
        ))}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="heading-section">Claims</h2>
        {claimRows(description).map((row) =>
          row.verification ? (
            <VerifiedMark key={row.claim} title={row.label} verifiedAt={row.verification.verifiedAt} />
          ) : (
            <div key={row.claim} className="pl-6">
              {row.label}
              <br />
              <span className="text-small text-muted-foreground">Declared, not verified</span>
            </div>
          ),
        )}
      </section>
      {primary && (
        <section className="flex flex-col gap-2">
          <h2 className="heading-section">Endpoint</h2>
          <span className="text-code">{primary.uri}</span>
          <CopyButton text={primary.uri} label="Copy address" size="touch" />
          <span className="text-small text-muted-foreground">Finding an endpoint here does not grant access to it.</span>
        </section>
      )}
    </div>
  );
}

export function OverviewTab() {
  const description = useCurrentDescription();
  return (
    <>
      <Desktop description={description} />
      <Phone description={description} />
    </>
  );
}
