import { ClipboardCheck, FileText, Globe, Landmark, Layers, type LucideIcon, Plug, ScrollText, Settings, Users } from "lucide-react";
import type { ComponentType } from "react";
import { ReviewCount } from "@/components/registry/ReviewCount";
import { hasRole, type Role } from "@/lib/roles";
import { ACCESS_PATH, AUDIT_PATH, CONNECT_PATH, DOMAINS_PATH, NAMESPACES_PATH, REGISTRATIONS_PATH, REVIEWS_PATH, SETTINGS_PATH } from "@/lib/paths";

export interface MenuItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** The lowest role that may use the page; unset for pages open to anyone who can read the registry. */
  minimumRole?: Role;
  /** Other addresses under which this item is the current one (an authority's pages belong to Authorities). */
  alsoCurrentUnder?: string[];
  /** A count shown beside the label, such as the drafts waiting for review. */
  count?: ComponentType;
}

export interface MenuSection {
  label: string;
  items: MenuItem[];
}

/** The sidebar. Each page joins it in the plan step that builds the page (Publish with steps 8 and 9, Reviews with 10, Audit log and Settings with 14). */
export const MENU: MenuSection[] = [
  {
    label: "Discover",
    items: [
      { to: "/", label: "Authorities", icon: Landmark, alsoCurrentUnder: ["/authorities/"] },
      { to: DOMAINS_PATH, label: "Domains", icon: Layers },
      { to: CONNECT_PATH, label: "Connect an agent", icon: Plug },
    ],
  },
  {
    label: "Publish",
    items: [
      { to: REGISTRATIONS_PATH, label: "Registrations", icon: FileText, minimumRole: "publisher" },
      { to: NAMESPACES_PATH, label: "Namespaces", icon: Globe, minimumRole: "publisher" },
    ],
  },
  {
    label: "Operate",
    items: [
      { to: REVIEWS_PATH, label: "Reviews", icon: ClipboardCheck, minimumRole: "reviewer", count: ReviewCount },
      { to: AUDIT_PATH, label: "Audit log", icon: ScrollText, minimumRole: "administrator" },
      { to: ACCESS_PATH, label: "Access", icon: Users, minimumRole: "administrator" },
      { to: SETTINGS_PATH, label: "Settings", icon: Settings, minimumRole: "administrator" },
    ],
  },
];

export const REGISTRY_TITLE = "Context Authority Registry";

/** The menu a person sees: items their role cannot use are hidden, and so is a section left empty. */
export function menuFor(role: Role | undefined, menu: MenuSection[] = MENU): MenuSection[] {
  return menu
    .map((section) => ({ ...section, items: section.items.filter((item) => !item.minimumRole || hasRole(role, item.minimumRole)) }))
    .filter((section) => section.items.length > 0);
}

export function isCurrent(item: MenuItem, pathname: string): boolean {
  if (item.to === "/" ? pathname === "/" : pathname === item.to || pathname.startsWith(`${item.to}/`)) return true;
  return (item.alsoCurrentUnder ?? []).some((prefix) => pathname.startsWith(prefix));
}
