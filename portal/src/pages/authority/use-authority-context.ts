import { useOutletContext } from "react-router";
import type { Cad } from "@/services/registry.service";

/** The authority the layout loaded, handed to each tab. */
export function useCurrentAuthority(): Cad {
  return useOutletContext<Cad>();
}
