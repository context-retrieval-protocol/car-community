import { Logger as WorkerLogger, run, type JobHelpers, type Runner, type TaskList } from "graphile-worker";
import type { Logger } from "pino";

/**
 * Scheduled and queued work (endpoint checks, namespace rechecks, audit retention) runs on graphile-worker against the
 * registry's own database. Every job is declared once with defineJob and registered here; the same registry runs
 * inside the service or as a separate worker process (RUN_JOBS_IN_PROCESS).
 */
export interface JobDefinition<TPayload = unknown> {
  /** Unique task name, area:action, for example endpoint-checks:run (graphile-worker allows no dots). */
  name: string;
  /** Optional crontab schedule (graphile-worker syntax), for example "0 * * * *" for hourly. */
  schedule?: string;
  run(payload: TPayload, helpers: JobHelpers): Promise<void>;
}

export function defineJob<TPayload>(job: JobDefinition<TPayload>): JobDefinition<TPayload> {
  return job;
}

/** The task names graphile-worker accepts in a crontab. */
const JOB_NAME = /^[A-Za-z_][A-Za-z0-9_:-]*$/;

export class JobRegistry {
  private readonly jobs = new Map<string, JobDefinition>();

  register(...jobs: JobDefinition<never>[]): this {
    for (const job of jobs) {
      if (!JOB_NAME.test(job.name)) throw new Error(`Job name ${job.name} is not valid: use letters, digits, _, - and :`);
      if (this.jobs.has(job.name)) throw new Error(`Job ${job.name} is registered twice`);
      this.jobs.set(job.name, job as JobDefinition);
    }
    return this;
  }

  names(): string[] {
    return [...this.jobs.keys()];
  }

  taskList(): TaskList {
    return Object.fromEntries([...this.jobs.values()].map((job) => [job.name, (payload: unknown, helpers: JobHelpers) => job.run(payload, helpers)]));
  }

  crontab(): string {
    return [...this.jobs.values()]
      .filter((job) => job.schedule)
      .map((job) => `${job.schedule} ${job.name}`)
      .join("\n");
  }

  /** Starts processing jobs. The caller stops the returned runner on shutdown. */
  async start(options: { connectionString: string; concurrency: number; log: Logger }): Promise<Runner> {
    options.log.info({ jobs: this.names() }, "Starting job worker");
    return run({
      connectionString: options.connectionString,
      concurrency: options.concurrency,
      noHandleSignals: true,
      taskList: this.taskList(),
      crontab: this.crontab(),
      logger: jsonLogger(options.log),
    });
  }
}

/** Sends graphile-worker's own messages to the registry's structured log instead of the console. */
function jsonLogger(log: Logger): WorkerLogger {
  const levels = { error: "error", warning: "warn", info: "info", debug: "debug" } as const;
  return new WorkerLogger((scope) => (level, message, meta) => log[levels[level]]({ ...scope, ...meta }, message));
}
