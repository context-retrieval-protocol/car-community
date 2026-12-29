import { Link, useLocation } from "react-router";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { isCurrent, type MenuSection } from "@/app/menu";
import { useSession } from "@/hooks/use-session";
import { SessionPanel } from "./SessionPanel";

/**
 * The main navigation: a column beside the page, a sheet from the menu button on phones. The organization's name, when
 * the registry tells it to the signed-in person, sits under the title; who is signed in sits at its foot.
 */
export function AppSidebar({ title, sections }: { title: string; sections: MenuSection[] }) {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  const organization = useSession().data?.organization;
  return (
    <Sidebar className="border-r border-sidebar-border">
      <SidebarHeader className="px-[22px] pt-5 pb-0">
        <div className="font-semibold text-foreground">{title}</div>
        {organization && <div className="truncate text-sm text-muted-foreground">{organization}</div>}
      </SidebarHeader>
      <SidebarContent className="px-3 pt-5">
        <nav aria-label="Main" className="flex flex-col gap-5">
        {sections.map((section) => (
          <SidebarGroup key={section.label} className="p-0">
            <SidebarGroupLabel className="h-auto px-2.5 pb-1 text-xs font-normal text-muted-foreground">{section.label}</SidebarGroupLabel>
            <SidebarMenu className="gap-0">
              {section.items.map((item) => {
                const current = isCurrent(item, pathname);
                return (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      asChild
                      isActive={current}
                      className="h-auto min-h-9 gap-2.5 rounded-lg px-2.5 text-sidebar-foreground hover:bg-[#f0f0f0] hover:no-underline data-[active=true]:bg-sidebar-accent"
                    >
                      <Link to={item.to} aria-current={current ? "page" : undefined} onClick={() => setOpenMobile(false)}>
                        <item.icon aria-hidden="true" />
                        <span>{item.label}</span>
                        {item.count && <item.count />}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
        </nav>
      </SidebarContent>
      <SidebarFooter className="px-3 pt-0 pb-5">
        <SessionPanel />
      </SidebarFooter>
    </Sidebar>
  );
}
