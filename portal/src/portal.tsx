import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { AppProviders } from "@/app/AppProviders";
import { createRoutes, type PortalExtension } from "@/app/routes";
import { basePath } from "@/lib/base-path";
import { createQueryClient } from "@/services/query-client";
import { createRegistryClient } from "@/services/registry-client";
import { RegistryService } from "@/services/registry.service";
import { SessionService } from "@/services/session.service";

/**
 * Renders the portal into the page's #root element: the registry's own pages and, for a host serving the registry,
 * its extra pages and menu. The registry's own build calls it with nothing.
 */
export function mountPortal(extension: PortalExtension = {}): void {
  const root = document.getElementById("root");
  if (!root) throw new Error("The page has no #root element");
  createRoot(root).render(
    <StrictMode>
      <AppProviders service={new RegistryService(createRegistryClient())} session={new SessionService()} queryClient={createQueryClient()}>
        <RouterProvider router={createBrowserRouter(createRoutes(extension), { basename: basePath() || "/" })} />
      </AppProviders>
    </StrictMode>,
  );
}
