import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Namespace } from "@/services/registry.service";
import { problem } from "../support/fixtures";
import { FakeRegistry, page } from "../support/fake-registry";
import { renderRoute } from "../support/render";

const LIST = /^\/v1\/namespaces$/;
const CHECK = /^\/v1\/namespaces\/[^/]+\/check$/;
const record = (name: string) => ({ type: "TXT" as const, name: `_car.${name}`, value: "car-verify=q7Vd2mXk41TsLr8c" });

const NAMESPACES: Namespace[] = [
  { name: "acme.example", state: "verified", verifiedAt: "2026-06-02T10:00:00Z", publisherGroups: ["acme-context-publishers"], authorityCount: 9 },
  { name: "labs.acme.example", state: "failed", verifiedAt: "2026-10-14T10:00:00Z", record: record("labs.acme.example"), publisherGroups: ["acme-labs"], authorityCount: 0 },
  { name: "legal.acme.example", state: "pending", record: record("legal.acme.example"), publisherGroups: [], authorityCount: 0 },
];

const registry = (role: "administrator" | "publisher" = "administrator") => new FakeRegistry().signedInAs(role).on(LIST, page(NAMESPACES));

async function rows() {
  return within(await screen.findByRole("table", { name: "Namespaces" })).getAllByRole("row").slice(1);
}

describe("Namespaces page (F18, F24)", () => {
  it("lists each namespace with its proof, who can publish and how many authorities use it", async () => {
    renderRoute("/namespaces", registry());
    const [verified, failed, pending] = await rows();
    expect(verified).toHaveTextContent("acme.exampleVerified 2 Jun 2026DNS record, rechecked dailyacme-context-publishers9");
    expect(failed).toHaveTextContent("labs.acme.exampleFailedFix the DNS recordacme-labs0");
    expect(pending).toHaveTextContent("legal.acme.examplePendingFinish the DNS recordNo publisher group0");
    expect(within(failed!).getByRole("button", { name: "Fix the DNS record for labs.acme.example" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Namespaces" })).toBeInTheDocument();
    expect(screen.getByText("3 namespaces. Complete result.")).toBeInTheDocument();
    expect(document.title).toBe("Namespaces · Context Authority Registry");
  });

  it("adds a namespace and shows the record to publish", async () => {
    const fake = registry().onMethod("POST", LIST, (_url, body) => ({
      status: 201,
      body: { name: "legal2.acme.example", state: "pending", record: record("legal2.acme.example"), publisherGroups: [], authorityCount: 0, ...(body as object) },
    }));
    renderRoute("/namespaces", fake);
    await rows();
    fireEvent.click(screen.getByRole("button", { name: "Add namespace" }));
    const form = await screen.findByRole("dialog", { name: "Add namespace" });
    fireEvent.change(within(form).getByLabelText("Namespace"), { target: { value: " legal2.acme.example " } });
    await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Add namespace" })));
    expect(fake.callsTo("POST", LIST).map((c) => c.body)).toEqual([{ name: "legal2.acme.example" }]);

    const proof = await screen.findByRole("dialog", { name: "Prove control of legal2.acme.example" });
    expect(proof).toHaveTextContent("_car.legal2.acme.example");
    expect(proof).toHaveTextContent("car-verify=q7Vd2mXk41TsLr8c");
    expect(within(proof).getAllByRole("button", { name: "Copy" })).toHaveLength(2);
    expect(proof).toHaveTextContent("This proves who controls the name. It does not prove what an authority controls.");
  });

  it("shows why the registry refused a namespace, in the dialog", async () => {
    const fake = registry().onMethod("POST", LIST, { status: 409, body: { ...problem(409, "Conflicts with current state", "The namespace acme.example is already registered."), code: "namespace-exists" } });
    renderRoute("/namespaces", fake);
    await rows();
    fireEvent.click(screen.getByRole("button", { name: "Add namespace" }));
    const form = await screen.findByRole("dialog", { name: "Add namespace" });
    fireEvent.change(within(form).getByLabelText("Namespace"), { target: { value: "acme.example" } });
    await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Add namespace" })));
    expect(await within(form).findByText("The namespace acme.example is already registered.")).toBeInTheDocument();
  });

  it("checks a pending namespace's record and says what was found", async () => {
    const fake = registry().onMethod("POST", CHECK, { body: { ...NAMESPACES[2], lastCheckResult: "mismatch" } });
    renderRoute("/namespaces", fake);
    await rows();
    fireEvent.click(await screen.findByRole("button", { name: "Finish the DNS record for legal.acme.example" }));
    const proof = await screen.findByRole("dialog", { name: "Prove control of legal.acme.example" });
    await act(async () => fireEvent.click(within(proof).getByRole("button", { name: "Check record" })));
    expect(fake.callsTo("POST", CHECK).map((c) => c.url.pathname)).toEqual(["/v1/namespaces/legal.acme.example/check"]);
    await waitFor(() => expect(within(proof).getByRole("status")).toHaveTextContent("A TXT record is there, but its value is different."));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("closes once the record is found, and reads the list again", async () => {
    const fake = registry().onMethod("POST", CHECK, { body: { ...NAMESPACES[2], state: "verified", verifiedAt: "2026-12-23T10:00:00Z", lastCheckResult: "found" } });
    renderRoute("/namespaces", fake);
    await rows();
    fireEvent.click(await screen.findByRole("button", { name: "Finish the DNS record for legal.acme.example" }));
    const proof = await screen.findByRole("dialog", { name: "Prove control of legal.acme.example" });
    await act(async () => fireEvent.click(within(proof).getByRole("button", { name: "Check record" })));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fake.requestsTo(LIST).length).toBeGreaterThan(1);
  });

  it("lets a publisher see its namespaces but neither add nor prove one", async () => {
    renderRoute("/namespaces", registry("publisher"));
    await rows();
    expect(screen.queryByRole("button", { name: "Add namespace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /DNS record/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("Pending")[0]).toBeInTheDocument();
  });

  it("is closed to readers, and in the menu only from publisher up", async () => {
    renderRoute("/namespaces", new FakeRegistry().signedInAs("reader"));
    expect(await screen.findByText("No access")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Namespaces" })).not.toBeInTheDocument();
  });

  it("appears in the menu under Publish for publishers", async () => {
    renderRoute("/", registry("publisher").on(/^\/v1\/authorities$/, { body: { results: [], page: { pageSize: 50, hasMore: false }, total: 0 } }));
    expect(await screen.findByRole("link", { name: "Namespaces" })).toHaveAttribute("href", "/namespaces");
    expect(screen.getByText("Publish")).toBeInTheDocument();
  });
});
