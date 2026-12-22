import { Landmark, Layers, type LucideIcon, Plug } from "lucide-react";

export interface MenuItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Other addresses under which this item is the current one (an authority's pages belong to Authorities). */
  alsoCurrentUnder?: string[];
}

export interface MenuSection {
  label: string;
  items: MenuItem[];
}

/** The sidebar. Publish and Operate arrive with sign-in and roles (plan steps 6 onward). */
export const MENU: MenuSection[] = [
  {
    label: "Discover",
    items: [
      { to: "/", label: "Authorities", icon: Landmark, alsoCurrentUnder: ["/authorities/"] },
      { to: "/domains", label: "Domains", icon: Layers },
      { to: "/connect", label: "Connect an agent", icon: Plug },
    ],
  },
];

export const REGISTRY_TITLE = "Context Authority Registry";

export function isCurrent(item: MenuItem, pathname: string): boolean {
  if (item.to === "/" ? pathname === "/" : pathname === item.to || pathname.startsWith(`${item.to}/`)) return true;
  return (item.alsoCurrentUnder ?? []).some((prefix) => pathname.startsWith(prefix));
}
