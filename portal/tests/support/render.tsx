import { QueryClient } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AppProviders } from "@/app/AppProviders";
import { routes } from "@/app/routes";
import { createRegistryClient } from "@/services/registry-client";
import { RegistryService } from "@/services/registry.service";
import { FakeRegistry } from "./fake-registry";

export const REGISTRY_ORIGIN = "http://registry.test";

function providers(registry: FakeRegistry, children: ReactNode) {
  const service = new RegistryService(createRegistryClient({ baseUrl: REGISTRY_ORIGIN, fetch: registry.fetch }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <AppProviders service={service} queryClient={queryClient}>
      {children}
    </AppProviders>
  );
}

/** Opens the whole portal at an address, over a fake registry. */
export function renderRoute(path: string, registry = new FakeRegistry()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(providers(registry, <RouterProvider router={router} />));
  return { ...view, router, registry };
}

/** Renders one component inside a router, for components that link. */
export function renderWithRouter(ui: ReactNode, path = "/") {
  const router = createMemoryRouter([{ path: "*", element: ui }], { initialEntries: [path] });
  return { ...render(<RouterProvider router={router} />), router };
}
