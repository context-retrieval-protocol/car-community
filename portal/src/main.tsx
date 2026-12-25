import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { AppProviders } from "@/app/AppProviders";
import { routes } from "@/app/routes";
import { basePath } from "@/lib/base-path";
import { createQueryClient } from "@/services/query-client";
import { createRegistryClient } from "@/services/registry-client";
import { RegistryService } from "@/services/registry.service";
import { SessionService } from "@/services/session.service";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element");

createRoot(root).render(
  <StrictMode>
    <AppProviders service={new RegistryService(createRegistryClient())} session={new SessionService()} queryClient={createQueryClient()}>
      <RouterProvider router={createBrowserRouter(routes, { basename: basePath() || "/" })} />
    </AppProviders>
  </StrictMode>,
);
