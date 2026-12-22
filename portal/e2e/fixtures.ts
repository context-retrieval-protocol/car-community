import AxeBuilder from "@axe-core/playwright";
import { test as base, expect, type Page } from "@playwright/test";

/** Responses a page is meant to receive: the console reports them as errors, but they are the expected answer. */
export interface Expected {
  status: number;
  path: RegExp;
}

interface Fixtures {
  /** Fails the test on any console error or warning, or uncaught exception, except the expected responses. */
  consoleGuard: { expect: (response: Expected) => void };
  isPhone: boolean;
}

export const test = base.extend<Fixtures>({
  isPhone: async ({ viewport }, use) => use((viewport?.width ?? 1280) < 820),
  consoleGuard: [
    async ({ page }, use) => {
      const problems: string[] = [];
      const expected: Expected[] = [];
      const allowed = new Set<string>();
      page.on("response", (response) => {
        const url = new URL(response.url());
        if (expected.some((entry) => entry.status === response.status() && entry.path.test(url.pathname))) allowed.add(response.url());
      });
      page.on("console", (message) => {
        if (message.type() !== "error" && message.type() !== "warning") return;
        const source = message.location().url;
        if (message.text().startsWith("Failed to load resource") && allowed.has(source)) return;
        problems.push(`${message.type()}: ${message.text()} (${source})`);
      });
      page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
      await use({ expect: (response) => expected.push(response) });
      expect(problems, "console errors and warnings").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** WCAG 2.2 AA through axe, on the page as it stands. */
export async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
}
