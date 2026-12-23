import { createServiceContext } from "./service-context";
import type { SessionService } from "./session.service";

/** Supplies the session service to the hooks; tests supply one over a fake fetch. */
export const [SessionServiceProvider, useSessionService] = createServiceContext<SessionService>("useSessionService");
