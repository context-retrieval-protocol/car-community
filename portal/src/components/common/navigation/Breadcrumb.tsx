import { Link } from "react-router";

/** "Authorities / Enterprise Architecture Authority": the way back up, then where you are. */
export function Breadcrumb({ parent, current }: { parent: { to: string; label: string }; current: string }) {
  return (
    <nav aria-label="Breadcrumb" className="text-small text-muted-foreground">
      <Link to={parent.to} className="text-foreground">
        {parent.label}
      </Link>{" "}
      / <span aria-current="page">{current}</span>
    </nav>
  );
}
