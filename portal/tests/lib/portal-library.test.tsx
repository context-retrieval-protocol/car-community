import { QueryClient } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { KeyRound } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { ApiError, createRoutes, hostRequest, MENU, type MenuSection, PageHeader, PortalProviders, RequireRole } from "@/library";
import { FakeRegistry } from "../support/fake-registry";
import { renderRoute } from "../support/render";

/** A host's page, built only from the library's parts. */
function KeysPage() {
  return <PageHeader title="API clients" description="Clients for agents and automation." />;
}

const HOST_MENU: MenuSection[] = MENU.map((section) =>
  section.label === "Operate" ? { ...section, items: [...section.items, { to: "/api-clients", label: "API clients", icon: KeyRound, minimumRole: "administrator" }] } : section,
);

const hostRoutes = createRoutes({
  pages: [
    {
      path: "api-clients",
      element: (
        <RequireRole minimum="administrator" title="API clients">
          <KeysPage />
        </RequireRole>
      ),
    },
  ],
  menu: HOST_MENU,
});

describe("The portal as a library (a host's extra pages)", () => {
  it("serves a host's page inside the registry's shell, with its menu entry", async () => {
    renderRoute("/api-clients", new FakeRegistry().signedInAs("administrator"), hostRoutes);
    expect(await screen.findByRole("heading", { level: 1, name: "API clients" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: /main/i });
    expect(within(nav).getByRole("link", { name: "API clients" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Access" })).toBeInTheDocument();
  });

  it("keeps a host's page and its menu entry from those without the role", async () => {
    renderRoute("/api-clients", new FakeRegistry().signedInAs("reader"), hostRoutes);
    expect(await screen.findByRole("heading", { level: 1, name: "No access" })).toBeInTheDocument();
    expect(screen.getByText("API clients needs the Administrator role. Ask an administrator to give one of your groups this role.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "API clients" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "API clients" })).not.toBeInTheDocument();
  });

  it("still answers not found for an address no page has, and keeps the registry's own pages", async () => {
    renderRoute("/no-such-page", new FakeRegistry(), hostRoutes);
    expect(await screen.findByRole("heading", { level: 1, name: /not found/i })).toBeInTheDocument();
  });

  it("gives a host's own tests the portal's services over a fake registry, through PortalProviders", async () => {
    const registry = new FakeRegistry().signedInAs("administrator");
    const router = createMemoryRouter(hostRoutes, { initialEntries: ["/api-clients"] });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PortalProviders fetch={registry.fetch} baseUrl="http://registry.test" queryClient={queryClient}>
        <RouterProvider router={router} />
      </PortalProviders>,
    );
    expect(await screen.findByRole("heading", { level: 1, name: "API clients" })).toBeInTheDocument();
    expect(registry.requestsTo(/^\/auth\/session$/).length).toBeGreaterThan(0);
  });

  it("leaves the registry's own portal without the host's page", async () => {
    renderRoute("/api-clients", new FakeRegistry().signedInAs("administrator"));
    expect(await screen.findByRole("heading", { level: 1, name: /not found/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "API clients" })).not.toBeInTheDocument();
  });
});

describe("hostRequest", () => {
  const answer = (status: number, body?: unknown) => vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));

  it("calls the host's API under the registry's address with the portal's session, sending and reading JSON", async () => {
    const fetch = answer(201, { id: "c1" });
    expect(await hostRequest<{ id: string }>("v1/api-clients", { method: "POST", body: { name: "CI" }, fetch })).toEqual({ id: "c1" });
    const [address, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(address.href).toBe(`${window.location.origin}/v1/api-clients`);
    expect(init).toMatchObject({ method: "POST", credentials: "same-origin", body: JSON.stringify({ name: "CI" }) });
    expect(init.headers).toMatchObject({ accept: "application/json", "content-type": "application/json" });
  });

  it("answers undefined for no content, and sends no body for a read", async () => {
    const fetch = answer(204);
    expect(await hostRequest("/v1/api-clients/c1", { method: "DELETE", fetch })).toBeUndefined();
    const [, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(init.body).toBeUndefined();
    expect(init.headers).not.toHaveProperty("content-type");
  });

  it("throws the problem the host answered with, and a network failure as status 0", async () => {
    const refused = hostRequest("v1/api-clients", { fetch: answer(403, { title: "Administrators only.", code: "forbidden" }) });
    await expect(refused).rejects.toMatchObject({ status: 403, problem: { title: "Administrators only." } });
    await expect(refused).rejects.toBeInstanceOf(ApiError);
    const down = hostRequest("v1/api-clients", { fetch: vi.fn(async () => Promise.reject(new TypeError("offline"))) });
    await expect(down).rejects.toMatchObject({ status: 0 });
  });
});
