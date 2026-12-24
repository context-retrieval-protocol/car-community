import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MENU, menuFor } from "@/app/menu";
import { ROLES, type Role } from "@/lib/roles";
import { FakeRegistry } from "../support/fake-registry";
import { renderRoute } from "../support/render";

const DISCOVER = ["Authorities", "Domains", "Connect an agent"];

async function menuLabels(): Promise<string[]> {
  const nav = await screen.findByRole("navigation", { name: "Main" });
  return within(nav).getAllByRole("link").map((link) => link.textContent ?? "");
}

describe("Menu by role (plan step 6)", () => {
  it.each<[Role | undefined, string[]]>([
    [undefined, DISCOVER],
    ["reader", DISCOVER],
    ["publisher", [...DISCOVER, "Registrations", "Namespaces"]],
    ["reviewer", [...DISCOVER, "Registrations", "Namespaces", "Reviews"]],
    ["administrator", [...DISCOVER, "Registrations", "Namespaces", "Reviews", "Audit log", "Access", "Settings"]],
  ])("as %s shows exactly %j", async (role, expected) => {
    renderRoute("/", new FakeRegistry().signedInAs(role));
    await screen.findByText(role ? "Priya Raman" : "Sign in");
    expect(await menuLabels()).toEqual(expected);
  });

  it("hides a section none of whose items the role may use", () => {
    expect(menuFor("reader").map((s) => s.label)).toEqual(["Discover"]);
    expect(menuFor("publisher").map((s) => s.label)).toEqual(["Discover", "Publish"]);
    expect(menuFor("administrator").map((s) => s.label)).toEqual(["Discover", "Publish", "Operate"]);
  });

  it("gives every item that needs a role one of the four roles", () => {
    for (const item of MENU.flatMap((s) => s.items)) if (item.minimumRole) expect(ROLES).toContain(item.minimumRole);
  });
});

describe("Who is signed in, at the foot of the sidebar", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows nothing about sign-in when the registry has no identity provider", async () => {
    renderRoute("/domains");
    await menuLabels();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  });

  it("offers sign-in that comes back to the same page", async () => {
    renderRoute("/domains?x=1", new FakeRegistry().signedInAs(undefined));
    expect(await screen.findByRole("link", { name: "Sign in" })).toHaveAttribute("href", "http://registry.test/auth/sign-in?returnTo=%2Fdomains%3Fx%3D1");
  });

  it("shows the person's name and role, and signs out through the provider", async () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign } as Location);
    const registry = new FakeRegistry()
      .signedInAs("reviewer", { name: "Rosa Reviewer" })
      .onMethod("POST", /^\/auth\/sign-out$/, { body: { signOutUrl: "https://idp.example/logout?client_id=car-portal" } });
    renderRoute("/", registry);
    expect(await screen.findByText("Rosa Reviewer")).toBeInTheDocument();
    expect(screen.getByText("Reviewer")).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    expect(registry.callsTo("POST", /^\/auth\/sign-out$/)).toHaveLength(1);
    expect(assign).toHaveBeenCalledWith("https://idp.example/logout?client_id=car-portal");
  });

  it("says when a signed-in person has no role yet", async () => {
    renderRoute("/", new FakeRegistry().on(/^\/auth\/session$/, { body: { signInAvailable: true, signedIn: true, name: "New Person", namespaces: [] } }));
    expect(await screen.findByText("No role yet")).toBeInTheDocument();
  });
});

describe("Sign-in that did not finish", () => {
  it("explains and offers to sign in again", async () => {
    renderRoute("/sign-in-failed", new FakeRegistry().signedInAs(undefined));
    expect(screen.getByRole("heading", { level: 1, name: "Sign-in did not finish" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "http://registry.test/auth/sign-in?returnTo=%2F");
  });
});
