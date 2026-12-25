import { expect, expectAccessible, test } from "./fixtures";

/**
 * Someone finds an authority, reads each of its tabs, follows a domain, looks up how to connect an agent,
 * and reaches a withdrawn and a missing authority. Runs at 1280 px and 390 px.
 */

const ARCHITECTURE = "urn:car:acme.example:architecture";
const LEGACY = "urn:car:initech.example:legacy-integration";

test("the read journey", async ({ page, isPhone, consoleGuard }) => {
  await test.step("Authorities", async () => {
    await page.goto("./");
    await expect(page.getByRole("heading", { level: 1, name: "Authorities" })).toBeVisible();
    await expect(page.getByText(/authorities?\. Complete result\./).first()).toBeVisible();
    await expectAccessible(page);
  });

  await test.step("search", async () => {
    await page.getByRole("searchbox", { name: "Search authorities" }).fill("architecture");
    await expect(page).toHaveURL(/\?q=architecture/);
    await expect(page.getByRole("link", { name: "Enterprise Architecture Authority" }).first()).toBeVisible();
  });

  await test.step("authority overview", async () => {
    await page.getByRole("link", { name: "Enterprise Architecture Authority" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Enterprise Architecture Authority" })).toBeVisible();
    await expect(page.getByText(ARCHITECTURE).first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Claims" }).first()).toBeVisible();
    await expectAccessible(page);
  });

  for (const tab of [
    { name: "Endpoints", shows: page.getByText("Connect to the authority directly.", { exact: false }) },
    { name: "Semantic model", shows: page.getByRole("heading", { level: 2, name: "Where to read it" }) },
    { name: "History", shows: page.getByRole("table", { name: "Versions" }) },
    { name: "Description (JSON)", shows: page.getByText(`"authorityId": "${ARCHITECTURE}"`) },
  ]) {
    await test.step(`tab ${tab.name}`, async () => {
      await page.getByRole("navigation", { name: "Authority" }).getByRole("link", { name: tab.name }).click();
      await expect(tab.shows).toBeVisible();
      await expectAccessible(page);
    });
  }

  await test.step("domains, and back to the directory filtered by one", async () => {
    if (isPhone) await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Domains" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Domains" })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("link", { name: /in Architecture$/ }).click();
    await expect(page).toHaveURL(/\?domain=urn%3Acar%3Adomain%3Aarchitecture/);
    await expect(page.getByRole("link", { name: "Enterprise Architecture Authority" }).first()).toBeVisible();
  });

  await test.step("connect an agent", async () => {
    if (isPhone) await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Connect an agent" }).click();
    await expect(page.getByText(new URL("mcp", new URL("./", process.env.CAR_PORTAL_URL ?? "http://localhost:8480/")).href).first()).toBeVisible();
    await expect(page.getByRole("table", { name: "Tools" }).getByRole("rowheader")).toHaveText(["ca_discover", "ca_describe", "ca_endpoints", "ca_list_domains"]);
    await expectAccessible(page);
  });

  await test.step("withdrawn authority, found with the status filter", async () => {
    await page.goto("./");
    if (isPhone) {
      await page.getByRole("button", { name: "Filters" }).click();
      await page.getByRole("dialog", { name: "Filters" }).getByLabel("Registration status").selectOption("withdrawn");
      await page.getByRole("button", { name: "Show authorities" }).click();
    } else {
      await page.getByRole("combobox", { name: "Registration status" }).selectOption("withdrawn");
    }
    await page.getByRole("link", { name: "Legacy Integration Authority" }).first().click();
    await expect(page.getByRole("heading", { level: 2, name: /^Withdrawn on / })).toBeVisible();
    await expect(page.getByRole("definition").filter({ hasText: "Removed on withdrawal" })).toBeVisible();
    await expect(page.getByText(LEGACY).first()).toBeVisible();
    await expectAccessible(page);
  });

  await test.step("an authority that does not exist", async () => {
    consoleGuard.expect({ status: 404, path: /\/v1\/authorities\// });
    await page.goto(`authorities/${encodeURIComponent("urn:car:acme.example:payroll")}`);
    await expect(page.getByRole("heading", { level: 1, name: "Authority not found" })).toBeVisible();
    await expectAccessible(page);
  });
});
