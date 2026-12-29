# Context Authority Registry: implementation specification

Version 1 is one service and one database. It lets publishers register Context Authorities, lets people browse them in a portal, and lets agents discover them through four read-only MCP tools. It implements the [CAR specification](https://claude.ai/artifact/SahgnYeytaaCGc11rqkCtM) of 2026-12-23 and its JSON Schemas (version 0.12 since 2026-12-28). The interfaces are in [api.md](api.md) and the contract files in [`contracts/`](../../contracts/).

> **Agreed changes since this specification was written (2026-12-21):** the service uses Express rather than Fastify, following the route, validator, controller and service layering described in [DEVELOPING.md](../../DEVELOPING.md); database access uses Prisma. Everything else stands as written.

## Scope

**In version 1:** registration, review, publication, version history, status changes, discovery, recorded verifications, namespaces, roles, audit log and endpoint checks.

**Later:** importing from other registries, registry-to-registry search, semantic matching of agent requirements, and reading definitions from authorities through CRP. The data model already records where each registration came from, so federation can be added without a migration.

**Never:** relaying traffic between agents and authorities, ranking authorities, or hosting their semantic models. The draft rules these out.

## Answers to the draft's open questions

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

## Implementation decisions

Decisions taken while building version 1, where the draft or the requirements left a choice. The documentation and code refer to them by number ("decision 20"), and the numbers match the project's implementation plan. Decisions about the project's own technology are in [Technology](#technology); those about its own hosting are not listed. A change to a decision changes the code and these documents together.

| # | Decision | Answer | Status |
| --- | --- | --- | --- |
| 7 | Review on by default | Yes: a new registry requires review before publication, as the draft assumes. Administrators can turn it off. | Agreed 2026-12-24 |
| 8 | Anonymous discovery | Off by default; an administrator turns it on, so agents can discover without signing in. | Agreed 2026-12-24 |
| 10 | Two authorities in the same space | The space is a domain within a namespace. A draft that claims a domain another active authority in its namespace holds fails its checks; existing overlaps are flagged. | Agreed 2026-12-22 |
| 11 | Sign-in | Plain OpenID Connect against the organization's own provider, with the four roles. SSO federation, token policies and separating public from private registries are outside the community edition. | Agreed 2026-12-22 |
| 12 | Visibility levels (signed-in only, group-limited) | Kept: they rely only on the sign-in and its group claims. | Agreed 2026-12-22 |
| 14 | Who owns the contract files | The specification's JSON Schemas are copied unchanged into [`contracts/schemas`](../../contracts/schemas/); `car-openapi.yaml` and `car-mcp-tools.json` are this registry's own interface and reference them. Tool names stay `ca_discover`, `ca_describe`, `ca_endpoints` and `ca_list_domains`, and each declares its logical operation (`ca.discover` and so on). | Agreed 2026-12-23 |
| 15 | Fields the specification's CAD does not allow | Origin becomes `sourceRegistry` and `retrievedAt` on each answer; visibility moves to the registration record (management API only); `replacedBy`, `plannedWithdrawal` and the definition index move under extensions (`car:replacedBy`, `car:plannedWithdrawal`, `car:definitionIndex`); claims become the specification's `verification` object, and the claim records stay in the registration record. | Agreed 2026-12-23 |
| 16 | Identifier format | `urn:car:<namespace>:<name>` is this registry's registration rule (it is what namespace control checks), reported as a validation error; discovery accepts any URI as a criterion. The namespace is a lower-case domain name; the name is 1 to 64 letters of either case, digits, `-` and `_`, not ending with `-` (it may begin with one, as an organization id can), so a CA Provider can name authorities after its own organization ids (`urn:car:rkito.com:7dfF8O6mC0Sy4-tmOzjyx-steering`). Identifiers and allocated prefixes are compared exactly, with no case folding. | Agreed 2026-12-23; name part widened to upper case, `_` and a leading `-` 2026-12-29 |
| 17 | Discovery with no criteria | `ca_discover` requires one, as specified; the REST list browses without criteria. | Agreed 2026-12-23 |
| 18 | Registry-written fields in a registration request | The registry ignores `version`, `status`, `verification` and `updatedAt` and writes its own; the response's message says so, and `cadVersion` gives the version the registry assigns. | Agreed 2026-12-24 |
| 19 | Names on reviews and history | The person's name, as their identity provider gave it at the time, is kept with each submission and publication and never changes afterwards. | Agreed 2026-12-24 |
| 20 | Who may suspend an authority | Administrators suspend, lift a suspension, and change a suspended authority. Publishers deprecate, reinstate, withdraw and set availability. | Agreed 2026-12-24 |
| 21 | Which changes drop a verification | Publisher identity follows `publisher`; endpoint control follows `mcpEndpoints`; authority scope follows `scope` and `domains`; authority identity follows `name`. Registration ownership is never dropped by a new version. | Agreed 2026-12-24 |
| 22 | Who receives alerts | The addresses the operator lists in `ALERT_EMAILS`, beside `SMTP_URL`. Every alert is also an audit event and a log warning, so it is kept without a mail server. | Agreed 2026-12-24 |
| 23 | Which networks an administrator may open to endpoint checks | Networks inside 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10 and fc00::/7 only. Loopback, link-local (cloud metadata) and reserved space are never reachable. | Agreed 2026-12-24 |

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

With review on, nothing becomes active unapproved. A draft moves through review; publishing it makes or changes an authority, whose registration status then moves on its own.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Draft
  Draft --> InReview: submit, every check passing
  InReview --> Returned: return with a note
  Returned --> InReview: change and submit again
  InReview --> Published: approve, by another person
  Draft --> Published: submit, with review off
  Draft --> [*]: discard
  Returned --> [*]: discard
  InReview: In review
```

The registration status of a published authority, with who may make each move (decision 20). Status changes need no review and publish no new version.

```mermaid
stateDiagram-v2
  [*] --> Active: first version published
  Active --> Deprecated: deprecate (publisher)
  Deprecated --> Active: reinstate (publisher)
  Active --> Withdrawn: withdraw (publisher)
  Deprecated --> Withdrawn: withdraw (publisher)
  Active --> Suspended: suspend (administrator)
  Deprecated --> Suspended: suspend (administrator)
  Suspended --> Active: lift (administrator)
  Suspended --> Deprecated: lift (administrator)
  Suspended --> Withdrawn: withdraw (administrator)
```

`pending` is the registry's own state for a record not yet approved; only an administrator moves it, to `active` or `withdrawn`. Withdrawal is permanent. "Publisher" means a publisher of the authority's namespace.

A change to a published authority starts a new draft, and the current version stays live until the draft is approved. An administrator can turn review off, in which case a draft that passes every check is published on submission. Withdrawal keeps the record and its history but removes the endpoints, and its identifier is never used again.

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
| N15 | Quality | Contract tests against the OpenAPI file and tool schemas, plus one test per “MUST” in draft section 20.1 (19.1 before Working Draft 0.11) |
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
