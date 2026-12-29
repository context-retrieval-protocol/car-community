import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MENU, menuFor } from "@/app/menu";
import { formatDateTime } from "@/lib/format";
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

const ACCOUNT = {
  signInAvailable: true,
  signedIn: true,
  name: "Ada Admin",
  email: "ada@acme.example",
  role: "administrator",
  namespaces: ["acme.example"],
  organization: "Acme Corporation",
  provider: "Okta",
  signedInAt: "2026-12-29T09:15:00.000Z",
  expiresAt: "2026-12-29T17:15:00.000Z",
  roleGrants: [
    { role: "administrator", group: "car-administrators" },
    { role: "administrator", group: "platform-leads" },
    { role: "publisher", group: "acme-publishers", namespace: "acme.example" },
  ],
};

/** The rows of the Account panel, as label and value text. */
function accountRows(dialog: HTMLElement): Record<string, string> {
  const rows: Record<string, string> = {};
  for (const term of within(dialog).getAllByRole("term")) rows[term.textContent ?? ""] = term.nextElementSibling?.textContent ?? "";
  return rows;
}

describe("The Account panel", () => {
  let consoleErrors: ReturnType<typeof vi.spyOn>;
  let consoleWarnings: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    consoleErrors = vi.spyOn(console, "error");
    consoleWarnings = vi.spyOn(console, "warn");
  });
  afterEach(() => {
    expect(consoleErrors).not.toHaveBeenCalled();
    expect(consoleWarnings).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  async function openAccount(body: Record<string, unknown> = ACCOUNT) {
    const registry = new FakeRegistry().on(/^\/auth\/session$/, { body });
    renderRoute("/", registry);
    fireEvent.click(await screen.findByRole("button", { name: /Ada Admin/ }));
    return { dialog: await screen.findByRole("dialog", { name: "Account" }), registry };
  }

  it("shows the organization's name under the title", async () => {
    renderRoute("/", new FakeRegistry().on(/^\/auth\/session$/, { body: ACCOUNT }));
    expect(await screen.findByText("Acme Corporation")).toBeInTheDocument();
  });

  it("shows no organization when the registry names none, nor to someone signed out", async () => {
    renderRoute("/", new FakeRegistry().signedInAs("reader"));
    await screen.findByText("Priya Raman");
    expect(screen.queryByText("Acme Corporation")).not.toBeInTheDocument();
  });

  it("opens from the name and role, and lists who the person is, where the role comes from and the session", async () => {
    const { dialog } = await openAccount();
    expect(accountRows(dialog)).toEqual({
      Name: "Ada Admin",
      Email: "ada@acme.example",
      Organization: "Acme Corporation",
      Role: "Administratorfrom the group car-administratorsfrom the group platform-leadsPublishes under acme.example",
      "Signed in with": "Okta",
      "Signed in": formatDateTime("2026-12-29T09:15:00.000Z"),
      "Session ends": formatDateTime("2026-12-29T17:15:00.000Z"),
    });
    expect(within(dialog).queryByText(/acme-publishers/)).not.toBeInTheDocument();
  });

  it("names the namespace of a publisher's group", async () => {
    const { dialog } = await openAccount({ ...ACCOUNT, role: "publisher" });
    expect(within(dialog).getByText("from the group acme-publishers, for acme.example")).toBeInTheDocument();
    expect(within(dialog).queryByText(/car-administrators/)).not.toBeInTheDocument();
  });

  it("leaves out the provider when the registry does not name it", async () => {
    const { provider: _provider, ...withoutProvider } = ACCOUNT;
    const { dialog } = await openAccount(withoutProvider);
    expect(Object.keys(accountRows(dialog))).toEqual(["Name", "Email", "Organization", "Role", "Signed in", "Session ends"]);
  });

  it("leaves out what is missing or malformed in the registry's answer", async () => {
    const { dialog } = await openAccount({ ...ACCOUNT, email: "", organization: 3, signedInAt: "not a date", expiresAt: null, roleGrants: [{ role: "owner", group: "x" }, "y"] });
    expect(accountRows(dialog)).toEqual({ Name: "Ada Admin", Role: "AdministratorPublishes under acme.example", "Signed in with": "Okta" });
  });

  it("signs out from the panel", async () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign } as Location);
    const { dialog, registry } = await openAccount();
    registry.onMethod("POST", /^\/auth\/sign-out$/, { body: { signOutUrl: "https://idp.example/logout" } });
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Sign out" })));
    expect(registry.callsTo("POST", /^\/auth\/sign-out$/)).toHaveLength(1);
    expect(assign).toHaveBeenCalledWith("https://idp.example/logout");
  });

  it("closes again", async () => {
    const { dialog } = await openAccount();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Close" })));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
