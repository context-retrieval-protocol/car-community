/**
 * The server's public interface, for programs that build on the registry rather than run it as it is: start it with
 * their own configuration and container options, or compose its parts. Importing this module starts nothing.
 */
export { createApp } from "./app.js";
export { createDiscoveryApp } from "./discovery-app.js";
export { type AuthoritySearchSource, AuthorityService, type DiscoveryQuery } from "./services/authorities/authority.service.js";
export { type AuthorityPage } from "./lib/contract-types.js";
export { type RequestContext, systemContext } from "./lib/request-context.js";
export { Contracts, type ValidationIssue } from "./lib/contracts.js";
export { type Config, loadConfig } from "./config/config.js";
export { type Container, type ContainerOptions, createContainer } from "./container.js";
export { type RunningRegistry, type RunningWorker, type StartOptions, startRegistry, startWorker } from "./start.js";
export { type Authenticator } from "./lib/auth/authenticator.js";
export { Caller, type CallerIdentity, type Declaration, type Reach, ROLE_SCOPES, type Role, type RoleGrant } from "./lib/caller.js";
export { type PortalAbout, type PortalSession } from "./auth/auth.controller.js";
export { createSignIn, type SignIn, type SignInOptions } from "./auth/sign-in.js";
export { type Claims, hasRequiredClaims } from "./lib/auth/identity.js";
export { addressUnder } from "./lib/public-address.js";
export { BadRequestError, ForbiddenError, UnauthorizedError } from "./lib/errors.js";
export { runSmokeChecks, type SmokeCheck, SmokeFailure, type SmokeResult, smokeChecks, type SmokeTarget, smokeTarget } from "./smoke/smoke-checks.js";
