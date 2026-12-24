import type { ReactNode } from "react";
import { Link } from "react-router";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { RegistrationBadge } from "@/components/registry/AuthorityStatusBadges";
import { sentenceList } from "@/lib/format";
import { authorityPath } from "@/lib/paths";
import { CLAIM } from "@/lib/registry-labels";
import type { AuthorityResult, Cad } from "@/services/registry.service";

const claimsOf = (authority: Cad) => authority.verification?.verifiedClaims ?? [];
const verified = (authority: Cad) => (claimsOf(authority).length ? sentenceList(claimsOf(authority).map((claim) => CLAIM[claim as keyof typeof CLAIM] ?? claim)) : undefined);
const domainNames = (authority: Cad) => authority.domains.map((domain) => domain.name).join(", ");

/** Decision 10: an active authority that shares a domain with another in its namespace is flagged, saying with which. */
function overlapsOf(authorityId: string, warnings: string[]): string[] {
  return warnings.filter((w) => w.includes(`${authorityId} `));
}

function OverlapFlag({ authorityId, warnings }: { authorityId: string; warnings: string[] }) {
  const overlaps = overlapsOf(authorityId, warnings);
  if (!overlaps.length) return null;
  return (
    <div className="flex flex-col gap-1 pt-1">
      <StatusBadge label="Shares a domain" tone="attention" />
      {overlaps.map((w) => (
        <span key={w} className="text-[13px] leading-[18px] text-muted-foreground">
          {w}
        </span>
      ))}
    </div>
  );
}

const columns = (warnings: string[]): DataColumn<Cad>[] => [
  {
    id: "authority",
    header: "Authority",
    width: "42%",
    cell: (authority) => (
      <>
        <Link to={authorityPath(authority.authorityId)}>{authority.name}</Link>
        <div className="text-code text-muted-foreground">{authority.authorityId}</div>
      </>
    ),
  },
  { id: "domain", header: "Domain", width: "20%", cell: domainNames },
  {
    id: "registration",
    header: "Registration",
    width: "14%",
    cell: (authority) => (
      <>
        <RegistrationBadge status={authority.status.registration} />
        <OverlapFlag authorityId={authority.authorityId} warnings={warnings} />
      </>
    ),
  },
  {
    id: "verified",
    header: "Verified by this registry",
    width: "24%",
    cell: (authority) => verified(authority) ?? <span className="text-muted-foreground">Nothing verified</span>,
  },
];

/** Authorities as a table on wide screens and as a list on phones, from the same rows. */
export function AuthorityResults({ results, warnings = [], empty }: { results: AuthorityResult[]; warnings?: string[]; empty: ReactNode }) {
  const authorities = results.map((result) => result.cad);
  return (
    <>
      <div className="hidden md:block">
        <DataTable label="Authorities" columns={columns(warnings)} rows={authorities} rowKey={(authority) => authority.authorityId} minWidth={820} empty={empty} />
      </div>
      <div className="md:hidden">
        {authorities.length === 0 ? (
          empty
        ) : (
          <ul aria-label="Authorities" className="m-0 list-none border-t border-row-border p-0">
            {authorities.map((authority) => (
              <li key={authority.authorityId} className="border-b border-row-border">
                <Link to={authorityPath(authority.authorityId)} className="flex flex-col gap-1 py-3.5 no-underline hover:no-underline">
                  <span className="font-medium">{authority.name}</span>
                  <span className="text-code text-muted-foreground">{authority.authorityId}</span>
                  <span className="flex flex-wrap items-center gap-2 pt-1">
                    <RegistrationBadge status={authority.status.registration} />
                    <span className="text-small text-muted-foreground">{domainNames(authority)}</span>
                  </span>
                  <OverlapFlag authorityId={authority.authorityId} warnings={warnings} />
                  <span className="text-small text-muted-foreground">{verified(authority) ? `Verified: ${verified(authority)?.toLowerCase()}` : "Nothing verified"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
