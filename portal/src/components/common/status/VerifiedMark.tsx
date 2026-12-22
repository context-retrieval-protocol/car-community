import { ShieldCheck } from "lucide-react";
import { formatDate } from "@/lib/format";

/**
 * The shield appears only when this registry completed a check; it names when, and the basis.
 * `title` replaces "Verified <date>" as the first line (the phone board names the claim there).
 */
export function VerifiedMark({ verifiedAt, basis, title }: { verifiedAt: string; basis?: string; title?: string }) {
  const when = `Verified ${formatDate(verifiedAt)}`;
  return (
    <div className="flex gap-2">
      <span className="flex pt-0.5 text-good">
        <ShieldCheck className="size-4" aria-hidden="true" />
      </span>
      <span>
        {title ?? when}
        <br />
        <span className="text-[13px] leading-[18px] text-muted-foreground">{title ? when : basis}</span>
      </span>
    </div>
  );
}

export function NotVerified({ children = "Not verified" }: { children?: string }) {
  return <span className="text-muted-foreground">{children}</span>;
}
