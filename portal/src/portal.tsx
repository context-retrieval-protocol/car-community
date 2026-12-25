import type { QueryClient } from "@tanstack/react-query";
import { StrictMode, type ReactNode } from "react";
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
 * What every page needs around it: the registry and session services and the query cache. By default they talk to
 * the registry serving the page; a host's tests pass a fake fetch and an address, as the portal's own tests do.
 */
export function PortalProviders({
  children,
  fetch,
  baseUrl,
  queryClient,
}: {
  children: ReactNode;
  fetch?: typeof globalThis.fetch;
  baseUrl?: string;
  queryClient?: QueryClient;
}) {
  const options = { ...(fetch ? { fetch } : {}), ...(baseUrl ? { baseUrl } : {}) };
  return (
    <AppProviders service={new RegistryService(createRegistryClient(options))} session={new SessionService(options)} queryClient={queryClient ?? createQueryClient()}>
      {children}
    </AppProviders>
  );
}

/**
 * Renders the portal into the page's #root element: the registry's own pages and, for a host serving the registry,
 * its extra pages and menu. The registry's own build calls it with nothing.
 */
export function mountPortal(extension: PortalExtension = {}): void {
  const root = document.getElementById("root");
  if (!root) throw new Error("The page has no #root element");
  createRoot(root).render(
    <StrictMode>
      <PortalProviders>
        <RouterProvider router={createBrowserRouter(createRoutes(extension), { basename: basePath() || "/" })} />
      </PortalProviders>
    </StrictMode>,
  );
}
