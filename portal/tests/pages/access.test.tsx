import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { RoleAssignment } from "@/services/registry.service";
import { problem } from "../support/fixtures";
import { FakeRegistry, page } from "../support/fake-registry";
import { renderRoute } from "../support/render";

const ASSIGNMENTS: RoleAssignment[] = [
  { id: "a1", group: "acme-staff", role: "reader" },
  { id: "a2", group: "acme-context-publishers", role: "publisher", namespace: "acme.example" },
  { id: "a3", group: "acme-platform-admins", role: "administrator" },
];

function adminRegistry(assignments = ASSIGNMENTS) {
  return new FakeRegistry().signedInAs("administrator").on(/^\/v1\/role-assignments$/, page(assignments));
}

async function rows() {
  return within(await screen.findByRole("table", { name: "Role assignments" })).getAllByRole("row").slice(1);
}

describe("Access page (F23, F24)", () => {
  it("lists each group's role and what it applies to, and what each role can do", async () => {
    renderRoute("/access", adminRegistry());
    const [reader, publisher, admin] = await rows();
    expect(reader).toHaveTextContent("acme-staffReaderWhole registry");
    expect(publisher).toHaveTextContent("acme-context-publishersPublisheracme.example");
    expect(admin).toHaveTextContent("acme-platform-adminsAdministratorWhole registry");
    expect(screen.getByRole("heading", { level: 1, name: "Access" })).toBeInTheDocument();
    expect(screen.getByText("Roles come from groups in your identity provider. People are added and removed there.")).toBeInTheDocument();
    expect(screen.getByText("Also approve or return drafts, except their own, and record verifications.")).toBeInTheDocument();
    expect(document.title).toBe("Access · Context Authority Registry");
  });

  it("gives a group a role, naming the namespace for a publisher", async () => {
    const registry = adminRegistry().onMethod("POST", /^\/v1\/role-assignments$/, (_url, body) => ({
      status: 201,
      body: { id: "a4", ...(body as object) },
    }));
    renderRoute("/access", registry);
    await rows();
    fireEvent.click(screen.getByRole("button", { name: "Assign a role" }));
    const dialog = await screen.findByRole("dialog", { name: "Assign a role" });
    expect(within(dialog).queryByLabelText("Namespace")).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Group"), { target: { value: " acme-labs " } });
    fireEvent.change(within(dialog).getByLabelText("Role"), { target: { value: "publisher" } });
    fireEvent.change(within(dialog).getByLabelText("Namespace"), { target: { value: "labs.acme.example" } });
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Assign" })));

    expect(registry.callsTo("POST", /^\/v1\/role-assignments$/).map((c) => c.body)).toEqual([
      { group: "acme-labs", role: "publisher", namespace: "labs.acme.example" },
    ]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // The list is read again after the change.
    expect(registry.requestsTo(/^\/v1\/role-assignments$/).length).toBeGreaterThan(1);
  });

  it("shows why the registry refused an assignment, in the dialog", async () => {
    const registry = adminRegistry().onMethod("POST", /^\/v1\/role-assignments$/, {
      status: 409,
      body: problem(409, "Conflict", "This group already holds this role."),
    });
    renderRoute("/access", registry);
    await rows();
    fireEvent.click(screen.getByRole("button", { name: "Assign a role" }));
    const dialog = await screen.findByRole("dialog", { name: "Assign a role" });
    fireEvent.change(within(dialog).getByLabelText("Group"), { target: { value: "acme-staff" } });
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Assign" })));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This group already holds this role.");
  });

  it("removes a role after asking, and explains a refusal such as the last administrator", async () => {
    const registry = adminRegistry()
      .onMethod("DELETE", /^\/v1\/role-assignments\/a1$/, { status: 204 })
      .onMethod("DELETE", /^\/v1\/role-assignments\/a3$/, {
        status: 409,
        body: problem(409, "Conflict", "This is the last administrator group. Give another group the administrator role first."),
      });
    renderRoute("/access", registry);
    await rows();

    fireEvent.click(screen.getByRole("button", { name: "Remove Reader from acme-staff" }));
    let dialog = await screen.findByRole("dialog", { name: "Remove this role?" });
    expect(dialog).toHaveTextContent("acme-staff loses the Reader role.");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Remove" })));
    expect(registry.callsTo("DELETE", /^\/v1\/role-assignments\/a1$/)).toHaveLength(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove Administrator from acme-platform-admins" }));
    dialog = await screen.findByRole("dialog", { name: "Remove this role?" });
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Remove" })));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This is the last administrator group.");
  });

  it("says when no role has been assigned yet", async () => {
    renderRoute("/access", adminRegistry([]));
    expect(await screen.findByText("No roles assigned yet")).toBeInTheDocument();
  });

  it("asks an anonymous visitor to sign in, without reading assignments", async () => {
    const anonymous = new FakeRegistry().signedInAs(undefined);
    renderRoute("/access", anonymous);
    expect(await screen.findByRole("heading", { level: 1, name: "Sign in to continue" })).toBeInTheDocument();
    const signIn = screen.getAllByRole("link", { name: "Sign in" });
    expect(signIn[0]).toHaveAttribute("href", "http://registry.test/auth/sign-in?returnTo=%2Faccess");
    expect(anonymous.requestsTo(/^\/v1\/role-assignments$/)).toHaveLength(0);
  });

  it("tells a signed-in reader which role the page needs, without reading assignments", async () => {
    const reader = new FakeRegistry().signedInAs("reader");
    renderRoute("/access", reader);
    expect(await screen.findByRole("heading", { level: 1, name: "No access" })).toBeInTheDocument();
    expect(screen.getByText(/Access needs the Administrator role/)).toBeInTheDocument();
    expect(reader.requestsTo(/^\/v1\/role-assignments$/)).toHaveLength(0);
  });
});
