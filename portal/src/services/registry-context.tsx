import { createContext, type ReactNode, useContext } from "react";
import type { RegistryService } from "./registry.service";

const RegistryServiceContext = createContext<RegistryService | null>(null);

/** Supplies the registry service to the hooks; tests supply one over a fake fetch. */
export function RegistryServiceProvider({ service, children }: { service: RegistryService; children: ReactNode }) {
  return <RegistryServiceContext value={service}>{children}</RegistryServiceContext>;
}

export function useRegistryService(): RegistryService {
  const service = useContext(RegistryServiceContext);
  if (!service) throw new Error("useRegistryService is used outside RegistryServiceProvider");
  return service;
}
