import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const FONTS = ["@fontsource-variable/inter", "@fontsource-variable/jetbrains-mono"];

/** The fonts are under the SIL Open Font License, whose text must travel with them: it is served under /licenses/. */
function fontLicenses(): Plugin {
  const resolve = createRequire(import.meta.url).resolve;
  return {
    name: "font-licenses",
    apply: "build",
    generateBundle() {
      for (const font of FONTS) {
        const source = readFileSync(join(dirname(resolve(font)), "LICENSE"));
        this.emitFile({ type: "asset", fileName: `licenses/${font.split("/")[1]}-OFL.txt`, source });
      }
    },
  };
}

// The portal is served by the registry service from /. In development, Vite proxies the API to the local service.
export default defineConfig({
  // Relative addresses: the registry may serve the portal under a path, and names it with a <base href>.
  base: "./",
  plugins: [react(), tailwindcss(), fontLicenses()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 5173,
    proxy: {
      "/v1": "http://localhost:8480",
      "/mcp": "http://localhost:8480",
      "/auth": "http://localhost:8480",
      "/.well-known": "http://localhost:8480",
      "/healthz": "http://localhost:8480",
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
    // Libraries change less often than the portal: separate files stay cached across portal releases.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "vendor", test: /node_modules/ },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/support/setup.ts"],
    css: false,
    // Dates on the boards are shown in the reader’s time zone; tests pin one.
    env: { TZ: "UTC" },
  },
});
