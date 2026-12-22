import { useMutation, useQuery } from "@tanstack/react-query";
import { useSessionService } from "@/services/session-context";

export const sessionKey = ["session"] as const;

/** The person using the portal. Read once per page load; signing in or out reloads the page. */
export function useSession() {
  const service = useSessionService();
  return useQuery({ queryKey: sessionKey, queryFn: () => service.current(), staleTime: Infinity });
}

/** Ends the session and leaves for the provider's sign-out page. */
export function useSignOut() {
  const service = useSessionService();
  return useMutation({
    mutationFn: () => service.signOut(),
    onSuccess: (next) => window.location.assign(next),
  });
}
