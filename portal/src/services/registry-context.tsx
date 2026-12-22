import type { RegistryService } from "./registry.service";
import { createServiceContext } from "./service-context";

/** Supplies the registry service to the hooks; tests supply one over a fake fetch. */
export const [RegistryServiceProvider, useRegistryService] = createServiceContext<RegistryService>("useRegistryService");
