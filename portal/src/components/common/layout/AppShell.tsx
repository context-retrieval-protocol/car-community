import { Menu } from "lucide-react";
import type { ReactNode } from "react";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { menuFor, type MenuSection } from "@/app/menu";
import { useSession } from "@/hooks/use-session";
import { AppSidebar } from "./AppSidebar";

function PhoneHeader({ title }: { title: string }) {
  const { setOpenMobile } = useSidebar();
  return (
    <header className="flex h-14 items-center justify-between border-b border-border pr-2 pl-4 md:hidden">
      <span className="font-semibold">{title}</span>
      <button
        type="button"
        aria-label="Open menu"
        onClick={() => setOpenMobile(true)}
        className="flex size-11 items-center justify-center rounded-lg bg-transparent"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>
    </header>
  );
}

/** Sidebar and page. On phones a header with the menu button takes the sidebar's place. The menu shows what the person's role may use. */
export function AppShell({ title, sections, children }: { title: string; sections: MenuSection[]; children: ReactNode }) {
  const session = useSession();
  const visible = menuFor(session.data?.role, sections);
  return (
    <SidebarProvider>
      <AppSidebar title={title} sections={visible} />
      <div className="flex min-w-0 flex-1 flex-col">
        <PhoneHeader title={title} />
        <main className="flex min-w-0 flex-1 flex-col gap-5 px-4 pt-5 pb-8 md:gap-6 md:px-10 md:pt-8 md:pb-12">{children}</main>
      </div>
    </SidebarProvider>
  );
}
