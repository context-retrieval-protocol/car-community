# Context Authority Registry: implementation specification

Version 1 is one service and one database. It lets publishers register Context Authorities, lets people browse them in a portal, and lets agents discover them through four read-only MCP tools. It implements the [CAR specification](https://claude.ai/artifact/SahgnYeytaaCGc11rqkCtM) of 2026-12-23 and its JSON Schemas (version 0.10). The interfaces are in [api.md](api.md) and the contract files in [`contracts/`](../../contracts/).

> **Agreed changes since this specification was written (2026-12-21):** the service uses Express rather than Fastify, following the route, validator, controller and service layering described in [DEVELOPING.md](../../DEVELOPING.md); database access uses Prisma. Everything else stands as written.

## Scope

**In version 1:** registration, review, publication, version history, status changes, discovery, recorded verifications, namespaces, roles, audit log and endpoint checks.

**Later:** importing from other registries, registry-to-registry search, semantic matching of agent requirements, and reading definitions from authorities through CRP. The data model already records where each registration came from, so federation can be added without a migration.

**Never:** relaying traffic between agents and authorities, ranking authorities, or hosting their semantic models. The draft rules these out.

## Decisions to confirm

The draft leaves 16 questions open (section 20). These are the ones version 1 cannot be built without, each with the simplest workable answer.

| Question | Version 1 answer | Reason |
| --- | --- | --- |
| Identifier scheme | `urn:car:{namespace}:{name}`, where the namespace is a domain name the publisher controls | Survives changes of vendor and endpoint, and ownership can be checked. `car` is not a registered URN namespace, so register it before public use. |
| Proof of ownership | A DNS TXT record on the namespace, rechecked daily | The [official MCP Registry](https://modelcontextprotocol.io/registry/authentication) also accepts DNS proof |
| Verification | Optional. A reviewer records one claim at a time, with its basis | Meets section 15.2 without inventing a framework |
| CAD schema | JSON Schema 2020-12, in [`contracts/car-openapi.yaml`](../../contracts/car-openapi.yaml) | MCP tool schemas use the same dialect |
| Semantic model reference | CRP versions, an entry reference and the endpoints that serve it | The entry reference is stored as given until CRP fixes its format |
| Shared endpoints | Each endpoint may name a header or `_meta` field that selects the authority | The client can discover the routing rule, as section 12.3 requires |
| Definition index | An optional summary the publisher supplies with each version | Avoids building a crawler. Source and version are always kept. |
| Tool names | `ca_discover` in place of `ca.discover`, and so on | MCP allows dots, but [some clients reject them](https://github.com/logly/mureo/pull/73) |
| CAD version | A whole number the registry assigns at publication | The publisher cannot reuse or skip one |
| Status, version and verification fields | Written only by the registry | The draft lists `status` and `version` as CAD attributes without saying who writes them |

## Functional requirements

The last column gives the section of the CAR draft each requirement implements.

### Discovery

| ID | Requirement | Draft |
| --- | --- | --- |
| F1 | Search authorities by text, domain, identifier, MCP version, CRP version, registration status, availability and definition category | 13.3 |
| F2 | Show active and deprecated authorities by default. Return withdrawn ones only when asked for. | 14.5 |
| F3 | Sort by name unless another sort is requested, and never imply a ranking | 13.5 |
| F4 | Mark every result set as complete or partial, with a cursor when partial. Report a failure as an error, never as an empty result. | 13.8 |
| F5 | Return the full CAD for an identifier, current or by version. Never substitute another authority. | 13.6 |
| F6 | Return endpoints with transport, protocol versions, sign-in needs and the selector for shared endpoints | 12, 13.7 |
| F7 | List domains with a description and the number of authorities the caller can see | 13.1 |
| F8 | Offer F1 to F7 through MCP and REST, from the same code, with the same visibility rules | 13, 17.1 |

### Registration

| ID | Requirement | Draft |
| --- | --- | --- |
| F9 | Create, save, check, submit and discard drafts, for a new authority or a change to one. One open draft per authority. | 14.1 |
| F10 | Check five things before submission: the schema, the identifier, control of the namespace, that endpoints answer, and that shared endpoints have a selector | 14.1, 19.2 |
| F11 | Fix the identifier at first submission. Reject any claim to an identifier already in use. | 7.1 |
| F12 | Require a statement of what the authority does not cover | 9.3 |
| F13 | Route submissions to a reviewer, who approves or returns them with a note. Submitters cannot approve their own. | 14.2 |
| F14 | Assign a new version on publication, keep every earlier version unchanged, and show what changed | 14.4 |
| F15 | Move an authority between active and deprecated, or withdraw it permanently, with a reason and an optional replacement. Never reuse a withdrawn identifier. | 14.5 |
| F16 | Keep availability separate from registration status, and let the publisher change it without review | 8.1 |
| F17 | Limit each authority to anyone, signed-in users or named groups. Answer “not found” to everyone else. | 18.3, 18.4 |

### Trust

| ID | Requirement | Draft |
| --- | --- | --- |
| F18 | Prove control of a namespace by DNS record before publishing under it. Alert administrators if a daily recheck fails. | 14.2 |
| F19 | Record a verification for one claim, with its basis, verifier, date, CAD version and optional expiry. Allow it to be revoked. | 15.2 |
| F20 | Show declared and verified information separately everywhere, in the portal and in responses | 15.1 |
| F21 | When a new version changes a verified claim, drop that verification until it is recorded again | 15.1 |
| F22 | Check endpoints on submission, on request and every hour. Show the result, and never change status or claim trust because of it. | 18.2 |

### Administration

| ID | Requirement | Draft |
| --- | --- | --- |
| F23 | Sign in through the organization’s identity provider. Map its groups to four roles: Reader, Publisher, Reviewer, Administrator. | 18.1 |
| F24 | Limit publishers to their assigned namespaces | 18.1 |
| F25 | Record every change with who, what and when, in a log nobody can edit. Allow search and CSV export. | 14.6 |
| F26 | Let administrators manage domains, namespaces, roles, review policy, anonymous discovery and endpoint checks | 13.2 |

## Lifecycle

With review on, nothing becomes active unapproved. Draft states are on the left, registration states on the right.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Draft
  Draft --> InReview: submit
  InReview --> Returned: return with a note
  Returned --> Draft: revise
  InReview --> Active: approve
  Active --> Deprecated: deprecate
  Deprecated --> Active: reinstate
  Active --> Withdrawn: withdraw, permanent
  Deprecated --> Withdrawn: withdraw, permanent
  InReview: In review
```

A change to a published authority starts a new draft, and the current version stays live until the draft is approved. An administrator can turn review off, in which case a draft that passes every check is published on submission. Withdrawal keeps the record and its history but removes the endpoints.

## Non-functional requirements

The numbers are proposed starting targets for a registry inside one organization. Confirm them before load testing.

| ID | Area | Requirement |
| --- | --- | --- |
| N1 | Speed | With 10,000 authorities and 50 requests a second, 95% of discovery calls finish within 300 ms and 95% of single lookups within 100 ms |
| N2 | Availability | 99.9% a month for discovery. Agents already connected to an authority are unaffected by a registry outage. |
| N3 | Scale | Application instances hold no state, so more can be added behind any load balancer |
| N4 | Recovery | Lose at most 5 minutes of data and restore within 1 hour. Rehearse a restore every quarter. |
| N5 | Sign-in | OpenID Connect for people. OAuth 2.1 tokens issued for this registry only, for agents and automation. No passwords or API keys stored. |
| N6 | Outbound checks | Endpoint checks allow HTTPS only, refuse private, loopback and cloud metadata addresses unless an administrator allows them, resolve DNS once per check, follow no redirects, and stop after 5 seconds |
| N7 | Untrusted text | Treat every CAD as untrusted. Show it as plain text in the portal, limit field lengths, and tell agents that results are data, not instructions. |
| N8 | Limits | 60 requests a minute without sign-in and 600 signed in, for each caller. A CAD may be at most 256 KB. |
| N9 | Audit | Append-only at the database level. Kept for 7 years by default, adjustable. |
| N10 | Privacy | Store only the name, email and group names needed for roles and audit |
| N11 | Accessibility | WCAG 2.2 AA. Everything works by keyboard, and status is never shown by colour alone. |
| N12 | Devices | Current Chrome, Edge, Firefox and Safari, from 390 px wide |
| N13 | Observability | OpenTelemetry traces, metrics and structured logs. Health and readiness endpoints. |
| N14 | Compatibility | REST changes within `/v1` only add. Support the current MCP version and the one before it. |
| N15 | Quality | Contract tests against the OpenAPI file and tool schemas, plus one test per “MUST” in draft section 19.1 |
| N16 | Deployment | One container image and one PostgreSQL database. Runs with Docker Compose or Kubernetes. |

## Portal pages

Nine menu items cover every task. The screens follow the portal design boards.

| Page | Address | Purpose | Lowest role |
| --- | --- | --- | --- |
| Authorities | `/authorities` | Search and filter. The home page. | Reader |
| Authority: overview | `/authorities/{id}` | Scope, and what is declared or verified | Reader |
| Authority: endpoints | `/authorities/{id}/endpoints` | Connection details and last check | Reader |
| Authority: semantic model | `/authorities/{id}/semantic-model` | Where to read the model, and its index | Reader |
| Authority: history | `/authorities/{id}/history` | Versions and differences | Reader |
| Authority: JSON | `/authorities/{id}/json` | The CAD as agents receive it | Reader |
| Domains | `/domains` | Browse by domain. Administrators add domains here. | Reader |
| Connect an agent | `/connect` | MCP address, configuration and tools | Reader |
| Registrations | `/registrations` | What my groups publish, and open drafts | Publisher |
| Register or edit | `/registrations/{draftId}` | One form with live checks | Publisher |
| Change status | Dialog on an authority | Deprecate, withdraw or mark unavailable | Publisher |
| Namespaces | `/namespaces` | See namespaces and their proof. Adding one needs an administrator. | Publisher |
| Prove control | Dialog on Namespaces | The DNS record to add | Administrator |
| Reviews | `/reviews` | Drafts waiting for approval | Reviewer |
| Review a change | `/reviews/{draftId}` | Differences, checks and the decision | Reviewer |
| Record verification | Dialog on an authority | One claim and its basis | Reviewer |
| Audit log | `/audit` | Search and export changes | Administrator |
| Access | `/access` | Map groups to roles | Administrator |
| Settings | `/settings` | Registry name and policies | Administrator |

The design also has boards for a withdrawn authority, a hidden or missing one, two phone layouts and a component sheet. Menu items a role cannot use are hidden. Sign-in uses the identity provider’s own page.

## Technology

Every component is open source, and the portal keeps the default shadcn/ui neutral look.

| Part | Choice |
| --- | --- |
| Portal | React, TypeScript and Vite |
| Components | shadcn/ui on Radix and Tailwind CSS, with Lucide icons and the Inter typeface |
| Tables and forms | TanStack Table and Query, React Hook Form, Zod |
| Service | Node.js, TypeScript and Express (agreed in place of Fastify), serving the portal, REST and MCP |
| MCP server | The official MCP TypeScript SDK |
| Schema checks | Ajv, with JSON Schema 2020-12 |
| Database | PostgreSQL, including its built-in text search and a job table for endpoint checks; Prisma for access (agreed) |
| Identity | Any OpenID Connect provider. Keycloak for local development. |
| Operations | OpenTelemetry, Docker |

### Data model

| Table | Holds |
| --- | --- |
| `authorities` | Identifier, status, availability, visibility, current version, origin |
| `authority_versions` | One unchangeable CAD per version, stored as JSON, with who published it and when |
| `drafts` | A proposed CAD, its state, check results and review note |
| `verifications` | Claim, basis, verifier, dates, CAD version, revocation |
| `endpoint_checks` | Latest results per endpoint |
| `domains` | Identifier, name, description |
| `namespaces` | Name, DNS challenge, proof state |
| `role_assignments` | Group, role, namespace |
| `audit_events` | Append-only history |
| `settings` | One row |

## Build order

Each step ends with something people can use.

1. **Read.** Schema, database, seed import, REST discovery, the four MCP tools, and the Authorities, Domains and Connect pages.
2. **Publish.** Sign-in, roles, namespaces, drafts, checks, review, versions and status changes.
3. **Trust and operate.** Verifications, hourly checks, audit log, settings, alerts and conformance tests.

## Open points

- CRP has no published version or reference format in the draft. Boards and examples use `0.1` and `crp://` as placeholders.
- Is review on by default? This specification assumes yes.
- Is there any need for anonymous discovery in the first deployment? It is off by default.
- Which identity provider will the first deployment use?
