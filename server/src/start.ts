import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Runner } from "graphile-worker";
import { createApp } from "./app.js";
import { type Config, config as loadedConfig } from "./config/config.js";
import { type Container, type ContainerOptions, createContainer } from "./container.js";
import { Caller } from "./lib/caller.js";
import { logger } from "./lib/logger.js";

export interface StartOptions {
  /** The configuration; read from the environment by default. */
  config?: Config;
  /** Passed to createContainer, to replace parts of the registry (identity, DNS, mail, database). */
  container?: ContainerOptions;
}

/** A running registry service. */
export interface RunningRegistry {
  container: Container;
  server: Server;
  /** The port it listens on (PORT, or the one the system chose for PORT=0). */
  port: number;
  /** Stops taking requests, stops the in-process job worker and closes the database pools. */
  stop(): Promise<void>;
}

/**
 * Starts the registry service: HTTP, and the job worker unless a separate worker process runs it. `node dist/main.js`
 * calls this; a program that embeds the registry calls it with its own configuration and container options.
 */
export async function startRegistry(options: StartOptions = {}): Promise<RunningRegistry> {
  const log = logger("main");
  const settings = options.config ?? loadedConfig();
  let runner: Runner | undefined;
  let runnerFailed = false;
  const jobsProbe = settings.RUN_JOBS_IN_PROCESS ? [{ name: "jobs", healthy: () => runner !== undefined && !runnerFailed }] : [];
  const container = createContainer(settings, { ...options.container, probes: [...(options.container?.probes ?? []), ...jobsProbe] });

  // The first administrator: a group from the configuration, until an administrator has assigned roles.
  if (settings.INITIAL_ADMINISTRATOR_GROUP) {
    const ctx = { requestId: "start", caller: Caller.system("start"), log };
    if (await container.services.access.ensureInitialAdministrator(ctx, settings.INITIAL_ADMINISTRATOR_GROUP)) {
      log.info({ group: settings.INITIAL_ADMINISTRATOR_GROUP }, "Gave the initial administrator group its role");
    }
  }
  if (!settings.OIDC_ISSUER) log.info("Sign-in is off: no identity provider is configured, every caller is anonymous");

  if (settings.RUN_JOBS_IN_PROCESS) {
    runner = await container.jobs.start({ connectionString: settings.DATABASE_URL, concurrency: 2, log: logger("jobs") });
    runner.promise.catch((err: unknown) => {
      runnerFailed = true;
      log.error({ err }, "Job worker stopped");
    });
  }

  const app = createApp(container);
  const server = await new Promise<Server>((resolve, reject) => {
    const listening = app.listen(settings.PORT, () => resolve(listening));
    listening.once("error", reject);
  });
  const port = (server.address() as AddressInfo).port;
  log.info({ port }, "Registry listening");

  return {
    container,
    server,
    port,
    async stop() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await runner?.stop();
      await container.close();
    },
  };
}

/** A running job worker. */
export interface RunningWorker {
  container: Container;
  /** Settles when the worker stops. */
  done: Promise<void>;
  stop(): Promise<void>;
}

/** Runs only the job worker, for deployments that set RUN_JOBS_IN_PROCESS=false on the service. */
export async function startWorker(options: StartOptions = {}): Promise<RunningWorker> {
  const settings = options.config ?? loadedConfig();
  const container = createContainer(settings, options.container);
  const runner = await container.jobs.start({ connectionString: settings.DATABASE_URL, concurrency: 4, log: logger("jobs") });
  return {
    container,
    done: runner.promise,
    async stop() {
      await runner.stop();
      await container.close();
    },
  };
}
