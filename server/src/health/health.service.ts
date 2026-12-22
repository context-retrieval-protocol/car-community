import { BaseService, type ServiceDependencies } from "../services/base.service.js";

export interface HealthReport {
  status: "ok" | "unavailable";
  checks: Record<string, "ok" | "failed">;
}

/** Something whose health readiness depends on, such as the in-process job worker. */
export interface HealthProbe {
  name: string;
  healthy(): boolean | Promise<boolean>;
}

/**
 * Liveness says the process answers; readiness says it can serve: the database answers and every probe is healthy
 * (N13). Load balancers send traffic only while readiness is ok.
 */
export class HealthService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly probes: HealthProbe[] = [],
  ) {
    super(deps);
  }

  live(): HealthReport {
    return { status: "ok", checks: {} };
  }

  async ready(): Promise<HealthReport> {
    const checks: HealthReport["checks"] = {};
    checks.database = await this.db.$queryRaw`SELECT 1`.then(
      () => "ok" as const,
      () => "failed" as const,
    );
    for (const probe of this.probes) {
      checks[probe.name] = await Promise.resolve(probe.healthy()).then(
        (ok) => (ok ? ("ok" as const) : ("failed" as const)),
        () => "failed" as const,
      );
    }
    const status = Object.values(checks).every((c) => c === "ok") ? "ok" : "unavailable";
    return { status, checks };
  }
}
