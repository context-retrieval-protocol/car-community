import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { RegistryServiceProvider } from "@/services/registry-context";
import type { RegistryService } from "@/services/registry.service";

/** Everything a page needs around it: the registry service and the query cache. Tests use the same providers. */
export function AppProviders({ service, queryClient, children }: { service: RegistryService; queryClient: QueryClient; children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <RegistryServiceProvider service={service}>{children}</RegistryServiceProvider>
    </QueryClientProvider>
  );
}
