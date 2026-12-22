import { Outlet, type RouteObject } from "react-router";
import { AppShell } from "@/components/common/layout/AppShell";
import { AuthoritiesPage } from "@/pages/authorities/AuthoritiesPage";
import { AuthorityLayout } from "@/pages/authority/AuthorityLayout";
import { DescriptionTab } from "@/pages/authority/DescriptionTab";
import { EndpointsTab } from "@/pages/authority/EndpointsTab";
import { HistoryTab } from "@/pages/authority/HistoryTab";
import { OverviewTab } from "@/pages/authority/OverviewTab";
import { SemanticModelTab } from "@/pages/authority/SemanticModelTab";
import { ConnectPage } from "@/pages/connect/ConnectPage";
import { DomainsPage } from "@/pages/domains/DomainsPage";
import { NotFoundPage } from "@/pages/not-found/NotFoundPage";
import { MENU, REGISTRY_TITLE } from "./menu";

/** Every portal page. Addresses are built with lib/paths.ts; keep the two in step. */
export const routes: RouteObject[] = [
  {
    element: (
      <AppShell title={REGISTRY_TITLE} sections={MENU}>
        <Outlet />
      </AppShell>
    ),
    children: [
      { index: true, element: <AuthoritiesPage /> },
      {
        path: "authorities/:authorityId",
        element: <AuthorityLayout />,
        children: [
          { index: true, element: <OverviewTab /> },
          { path: "endpoints", element: <EndpointsTab /> },
          { path: "semantic-model", element: <SemanticModelTab /> },
          { path: "history", element: <HistoryTab /> },
          { path: "description", element: <DescriptionTab /> },
        ],
      },
      { path: "domains", element: <DomainsPage /> },
      { path: "connect", element: <ConnectPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];
