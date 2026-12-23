import { useOutletContext } from "react-router";
import type { AuthorityDescription, Cad } from "@/services/registry.service";

/** The authority the layout loaded, handed to each tab: its CAD, provenance and verification records. */
export function useCurrentDescription(): AuthorityDescription {
  return useOutletContext<AuthorityDescription>();
}

/** The CAD of the authority the layout loaded. */
export function useCurrentAuthority(): Cad {
  return useCurrentDescription().cad;
}
