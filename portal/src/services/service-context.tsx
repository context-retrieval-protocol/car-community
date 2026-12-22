import { type Context, createContext, type ReactNode, useContext } from "react";

/**
 * A React context for one service, so pages and hooks get services from their providers and tests can supply their
 * own. Returns the provider and the hook that reads it.
 */
export function createServiceContext<T>(name: string) {
  const ServiceContext: Context<T | null> = createContext<T | null>(null);
  function Provider({ service, children }: { service: T; children: ReactNode }) {
    return <ServiceContext value={service}>{children}</ServiceContext>;
  }
  function useService(): T {
    const service = useContext(ServiceContext);
    if (!service) throw new Error(`${name} is used outside its provider`);
    return service;
  }
  return [Provider, useService] as const;
}
