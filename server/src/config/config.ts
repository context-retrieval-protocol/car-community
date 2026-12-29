import { z } from "zod";

/**
 * The service's configuration, read once from the environment and checked. A missing or malformed value stops the
 * service at start, never at the first request that needs it. docs/configuration.md lists every variable.
 */
const ConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8480),
  /** The service's own login role, a member of car_app (see the first migration). */
  DATABASE_URL: z.url(),
  /** The database owner, used only to run migrations. */
  DATABASE_MIGRATION_URL: z.url().optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  /** Public address of the registry, used in links it returns (cadRef). */
  PUBLIC_URL: z.url().default("http://localhost:8480"),
  /** Name this registry gives itself in origin.registry and verifiedBy. */
  /** This registry's identifier in the answers it gives (CAR sourceRegistry), a URI. Defaults to PUBLIC_URL. */
  REGISTRY_ID: z.url().optional(),
  /** Express "trust proxy": how many proxies sit in front, so the caller address used for rate limits is right. */
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  /** Hostname that serves MCP at its root as well as at /mcp, for example mcp.contextauthorityregistry.com. */
  MCP_HOST: z.string().min(1).optional(),
  CORS_ORIGINS: z
    .string()
    .default("")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** Run the job worker inside the service process. Set false when a separate worker process runs. */
  RUN_JOBS_IN_PROCESS: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  /** Where the built portal lives; served from / when present. */
  PORTAL_DIST: z.string().default("../portal/dist"),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
  OTEL_SERVICE_NAME: z.string().default("car-community"),

  /** The organization's OpenID Connect provider (issuer URL). Unset: sign-in is off and every caller is anonymous. */
  OIDC_ISSUER: z.url().optional(),
  /** The portal's client at the provider. */
  OIDC_CLIENT_ID: z.string().min(1).optional(),
  /** Only for a confidential client; a public client signs in with PKCE alone. */
  OIDC_CLIENT_SECRET: z.string().min(1).optional(),
  /** The audience agents' bearer tokens must name: this registry and no other (N5). Defaults to PUBLIC_URL. */
  OIDC_AUDIENCE: z.string().min(1).optional(),
  /** Scopes the portal asks for at sign-in. Add the provider's groups scope if it sends groups only on request. */
  OIDC_SCOPES: z.string().min(1).default("openid profile email"),
  /** The token claim that lists the caller's groups. */
  OIDC_GROUPS_CLAIM: z.string().min(1).default("groups"),
  /** How long a portal session lasts before the person signs in again. */
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(8),
  /** The organization this registry belongs to, shown to signed-in people in the portal. Unset: not shown. */
  ORGANIZATION_NAME: z.string().trim().min(1).optional(),
  /** A short name for the identity provider (for example Okta), shown in the portal's Account panel. Unset: not shown. */
  OIDC_PROVIDER_NAME: z.string().trim().min(1).optional(),
  /** Group given the administrator role at start when no group has it yet, so the first administrator can sign in. */
  INITIAL_ADMINISTRATOR_GROUP: z.string().min(1).optional(),

  /** Where alert emails are sent from, for example smtp://user:pass@mail.example:587 or smtps://... Unset: no email. */
  SMTP_URL: z.url().optional(),
  /** Administrators' addresses that receive alerts, comma-separated (F18: a failed namespace recheck). */
  ALERT_EMAILS: z
    .string()
    .default("")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(z.email())),
  /** The sender of alert emails. */
  ALERT_FROM: z.string().min(3).default("Context Authority Registry <no-reply@localhost>"),
}).superRefine((c, ctx) => {
  if (c.SMTP_URL && !c.ALERT_EMAILS.length) ctx.addIssue({ code: "custom", path: ["ALERT_EMAILS"], message: "required when SMTP_URL is set" });
  if (c.SMTP_URL && !/^smtps?:$/.test(new URL(c.SMTP_URL).protocol)) ctx.addIssue({ code: "custom", path: ["SMTP_URL"], message: "must be an smtp:// or smtps:// address" });
  if (c.OIDC_ISSUER && !c.OIDC_CLIENT_ID) ctx.addIssue({ code: "custom", path: ["OIDC_CLIENT_ID"], message: "required when OIDC_ISSUER is set" });
  if (!c.OIDC_ISSUER && (c.OIDC_CLIENT_ID || c.OIDC_CLIENT_SECRET)) {
    ctx.addIssue({ code: "custom", path: ["OIDC_ISSUER"], message: "required when an OIDC client is set" });
  }
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid configuration: ${problems}`);
  }
  return parsed.data;
}

let current: Config | undefined;

/** The configuration of this process, loaded on first use. */
export function config(): Config {
  current ??= loadConfig();
  return current;
}
