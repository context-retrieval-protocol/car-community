import { QueryClient } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, type RouteObject, RouterProvider } from "react-router";
import { AppProviders } from "@/app/AppProviders";
import { routes } from "@/app/routes";
import { createRegistryClient } from "@/services/registry-client";
import { RegistryService } from "@/services/registry.service";
import { SessionService } from "@/services/session.service";
import { FakeRegistry } from "./fake-registry";

export const REGISTRY_ORIGIN = "http://registry.test";

function providers(registry: FakeRegistry, children: ReactNode) {
  const service = new RegistryService(createRegistryClient({ baseUrl: REGISTRY_ORIGIN, fetch: registry.fetch }));
  const session = new SessionService({ baseUrl: REGISTRY_ORIGIN, fetch: registry.fetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <AppProviders service={service} session={session} queryClient={queryClient}>
      {children}
    </AppProviders>
  );
}

/** Opens the whole portal at an address, over a fake registry; a host's portal passes its own routes. */
export function renderRoute(path: string, registry = new FakeRegistry(), portalRoutes: RouteObject[] = routes) {
  const router = createMemoryRouter(portalRoutes, { initialEntries: [path] });
  const view = render(providers(registry, <RouterProvider router={router} />));
  return { ...view, router, registry };
}

/** Renders one component inside a router and the providers, for components that link or read the session. */
export function renderWithRouter(ui: ReactNode, path = "/", registry = new FakeRegistry()) {
  const router = createMemoryRouter([{ path: "*", element: ui }], { initialEntries: [path] });
  return { ...render(providers(registry, <RouterProvider router={router} />)), router, registry };
}
