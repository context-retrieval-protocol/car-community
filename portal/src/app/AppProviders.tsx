import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { RegistryServiceProvider } from "@/services/registry-context";
import type { RegistryService } from "@/services/registry.service";
import { SessionServiceProvider } from "@/services/session-context";
import type { SessionService } from "@/services/session.service";

/** Everything a page needs around it: the registry and session services and the query cache. Tests use the same providers. */
export function AppProviders({
  service,
  session,
  queryClient,
  children,
}: {
  service: RegistryService;
  session: SessionService;
  queryClient: QueryClient;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <SessionServiceProvider service={session}>
        <RegistryServiceProvider service={service}>{children}</RegistryServiceProvider>
      </SessionServiceProvider>
    </QueryClientProvider>
  );
}
