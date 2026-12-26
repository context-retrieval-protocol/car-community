import { Outlet, type RouteObject } from "react-router";
import { AppShell } from "@/components/common/layout/AppShell";
import { RequireRole } from "@/components/common/layout/RequireRole";
import { AccessPage } from "@/pages/access/AccessPage";
import { AuditPage } from "@/pages/audit/AuditPage";
import { type HiddenSetting, SettingsPage } from "@/pages/settings/SettingsPage";
import { NamespacesPage } from "@/pages/namespaces/NamespacesPage";
import { RegisterPage } from "@/pages/register/RegisterPage";
import { RegistrationsPage } from "@/pages/registrations/RegistrationsPage";
import { ReviewPage } from "@/pages/reviews/ReviewPage";
import { ReviewsPage } from "@/pages/reviews/ReviewsPage";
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
import { SignInFailedPage } from "@/pages/sign-in-failed/SignInFailedPage";
import { MENU, type MenuSection, REGISTRY_TITLE } from "./menu";

/** What a host serving the portal adds: its own pages, and the menu they appear in. */
export interface PortalExtension {
  /** Extra pages, placed before the "not found" page; wrap each in RequireRole as the registry's own pages are. */
  pages?: RouteObject[];
  /** The sidebar; defaults to the registry's own (MENU). */
  menu?: MenuSection[];
  /** Settings the host decides itself, left off the Settings page; saving keeps their stored values. */
  hiddenSettings?: HiddenSetting[];
}

/** Every portal page, with a host's extra pages. Addresses are built with lib/paths.ts; keep the two in step. */
export function createRoutes(extension: PortalExtension = {}): RouteObject[] {
  return [
    {
      element: (
        <AppShell title={REGISTRY_TITLE} sections={extension.menu ?? MENU}>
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
        {
          path: "registrations",
          element: (
            <RequireRole minimum="publisher" title="Registrations">
              <RegistrationsPage />
            </RequireRole>
          ),
        },
        {
          path: "registrations/new",
          element: (
            <RequireRole minimum="publisher" title="Register an authority">
              <RegisterPage />
            </RequireRole>
          ),
        },
        {
          path: "registrations/drafts/:draftId",
          element: (
            <RequireRole minimum="publisher" title="Register an authority">
              <RegisterPage />
            </RequireRole>
          ),
        },
        {
          path: "namespaces",
          element: (
            <RequireRole minimum="publisher" title="Namespaces">
              <NamespacesPage />
            </RequireRole>
          ),
        },
        {
          path: "reviews",
          element: (
            <RequireRole minimum="reviewer" title="Reviews">
              <ReviewsPage />
            </RequireRole>
          ),
        },
        {
          path: "reviews/:draftId",
          element: (
            <RequireRole minimum="reviewer" title="Review a change">
              <ReviewPage />
            </RequireRole>
          ),
        },
        {
          path: "access",
          element: (
            <RequireRole minimum="administrator" title="Access">
              <AccessPage />
            </RequireRole>
          ),
        },
        {
          path: "audit",
          element: (
            <RequireRole minimum="administrator" title="Audit log">
              <AuditPage />
            </RequireRole>
          ),
        },
        {
          path: "settings",
          element: (
            <RequireRole minimum="administrator" title="Settings">
              <SettingsPage hidden={extension.hiddenSettings} />
            </RequireRole>
          ),
        },
        ...(extension.pages ?? []),
        { path: "sign-in-failed", element: <SignInFailedPage /> },
        { path: "*", element: <NotFoundPage /> },
      ],
    },
  ];
}

/** The registry's own pages. */
export const routes: RouteObject[] = createRoutes();
