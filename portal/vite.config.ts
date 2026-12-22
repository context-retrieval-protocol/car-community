import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The portal is served by the registry service from /. In development, Vite proxies the API to the local service.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/v1": "http://localhost:8480", "/mcp": "http://localhost:8480", "/healthz": "http://localhost:8480" },
  },
  build: { outDir: "dist", sourcemap: true },
});
