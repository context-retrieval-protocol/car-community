import { NavLink } from "react-router";
import { cn } from "@/lib/utils";

export interface TabLink {
  to: string;
  label: string;
  /** Match the address exactly (the first tab, whose address is the parent's). */
  end?: boolean;
}

/** Tabs drawn as links: each tab has its own address, so it can be shared and reopened. */
export function TabsNav({ label, tabs }: { label: string; tabs: TabLink[] }) {
  return (
    <nav aria-label={label} className="flex gap-x-6 gap-y-1 border-b border-border max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 md:flex-wrap">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end ?? false}
          className={({ isActive }) =>
            cn(
              "-mb-px border-b-2 pb-2.5 font-medium whitespace-nowrap no-underline hover:no-underline",
              isActive ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
