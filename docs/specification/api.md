# API specification

Agents use the MCP server at `/mcp`. The portal and automation use REST under `/v1`. Both return the same objects: the MCP tools answer in the [CAR specification](https://claude.ai/artifact/SahgnYeytaaCGc11rqkCtM)'s request and response forms (section 13.9), and REST returns the same forms with a few registry-only fields added. The machine-readable contract is the specification's JSON Schemas in [`contracts/schemas`](../../contracts/schemas/) (schema version 0.12), with [`car-openapi.yaml`](../../contracts/car-openapi.yaml) (OpenAPI 3.1) and [`car-mcp-tools.json`](../../contracts/car-mcp-tools.json) built on them. `GET /v1/registry` lists the schema identifiers the registry supports and how each CAR operation is bound.

## Conventions

- **Sign-in:** OAuth bearer tokens with the scopes `car.read`, `car.publish`, `car.review` and `car.admin`. A scope never exceeds the caller’s role.
- **Identifiers:** a Context Authority identifier is any URI, as the specification allows. This registry registers only `urn:car:{namespace}:{name}`. Percent-encode an identifier in a path, for example `/v1/authorities/urn%3Acar%3Aacme.example%3Aarchitecture`.
- **Paging of authorities:** `page.pageSize` (25 by default, 200 at most) and `page.cursor` in MCP, `limit` and `cursor` in REST. Every page returns `page.hasMore`; when it is true, `page.nextCursor` is present. A cursor belongs to the criteria it was issued for. Pages follow the sort order, not a snapshot: an authority published between two pages appears in a later page if it sorts after the cursor.
- **Paging of other lists:** `limit` (25 by default, 100 at most) and `cursor`. Every list returns `completeness`. When it is `partial`, `nextCursor` is present.
- **Concurrent edits:** updates to drafts, status and settings need `If-Match` with the last `ETag`. A stale one returns 412.
- **Errors:** REST answers `application/problem+json` (RFC 9457), with a stable `code`, the CAR error code `carCode`, `retryable`, a `correlationId` and a list of failed checks. MCP tools answer the CAR error object: `code`, `message`, `retryable`, `details` and `correlationId`.
- **Hidden items:** an authority the caller may not see returns 404, the same as one that does not exist.

## MCP tools

The server follows [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/changelog), which has no sessions or handshake. It implements `server/discover`, requires the `Mcp-Method` and `Mcp-Name` headers, and returns tools in a fixed order. All four tools are read-only.

| Tool | CAR operation | Input | Output |
| --- | --- | --- | --- |
| `ca_discover` | `ca.discover` | At least one of `authorityIds`, `domains`, `resourceTypeIds`, `relationshipTypeIds`, `capabilityIds`, `textQuery`; also `protocolRequirements`, `registrationStatuses`, `verificationStates`, `page` | `results[]`, `page`, `warnings[]` |
| `ca_describe` | `ca.describe` | `authorityId` (required), `version` | `cad`, `sourceRegistry`, `retrievedAt`, `verification` |
| `ca_endpoints` | `ca.endpoints` | `authorityId` (required), `endpointIds[]` | `authorityId`, `endpoints[]`, `retrievedAt` |
| `ca_list_domains` | `ca.list_domains` | `page` | `domains[]` with authority counts, `page` |

- **Criteria:** within one list any value matches; different criteria must all match. `resourceTypeIds` match `scope.resourceTypeIds`, `relationshipTypeIds` match the publisher's `car:definitionIndex` extension, and `capabilityIds` match capabilities declared as supported. `registrationStatuses` defaults to active and deprecated.
- **Results:** each result is the complete CAD (`representation: "complete"`), with the registry it came from and when.
- **Schemas:** tools/list gives each tool's input and output schema with the specification schemas it uses embedded under `$defs`, so a client resolves every reference without fetching anything. Each tool names its CAR operation in `_meta["com.contextauthorityregistry/operation"]`.
- Results come back as structured content that matches the tool’s output schema.
- An unknown identifier returns a tool error with the code `authority-not-found`. A failed search returns an error, never an empty list.

## REST endpoints

There are 29 operations. Roles are cumulative, from Reader up to Administrator.

### Discovery

| Method | Path | Purpose | Role |
| --- | --- | --- | --- |
| GET | `/v1/authorities` | Find authorities: the criteria of `ca_discover` as repeated parameters (`authorityId`, `domain`, `resourceType`, `relationshipType`, `capability`, `q`, `mcpVersion`, `crpVersion`, `registration`, `verification`), plus `operation`, `definitionCategory`, `verifiedClaim`, `namespace` and `sort`. Without criteria it lists everything the caller can see. Adds `total`. | Reader |
| GET | `/v1/authorities/{authorityId}` | One CAD, current or `?version=`. Adds the `verifications[]` records and, for the authority's publishers, reviewers and administrators, `visibility`. | Reader |
| GET | `/v1/authorities/{authorityId}/endpoints` | Connection details, `?endpointId=` to choose. Adds `cadVersion` and the latest `checks[]`. | Reader |
| GET | `/v1/authorities/{authorityId}/versions` | Published versions, newest first, each with who published it (`publishedByName`, as at the time) and the fields it changed | Reader |
| GET | `/v1/authorities/{authorityId}/versions/{version}/changes` | What a version changed against the one before it: `previousVersion` and `changes[]` (field by field, as below). The first version changes nothing. | Reader |
| GET | `/v1/domains` | Domains | Reader |
| GET | `/v1/registry` | The schema identifiers supported and each CAR operation's tool and REST operation | Reader |

With anonymous discovery on, these also work without sign-in for authorities visible to anyone.

### Drafts and review

| Method | Path | Purpose | Role |
| --- | --- | --- | --- |
| GET | `/v1/drafts` | My drafts, newest change first. `?state=in_review` is the review queue, oldest submission first; `?authorityId=` gives one authority's drafts. | Publisher |
| POST | `/v1/drafts` | Start a new authority or a change | Publisher |
| GET | `/v1/drafts/{draftId}` | A draft with its checks and differences | Publisher |
| PUT | `/v1/drafts/{draftId}` | Save | Publisher |
| DELETE | `/v1/drafts/{draftId}` | Discard | Publisher |
| POST | `/v1/drafts/{draftId}/check` | Run the checks | Publisher |
| POST | `/v1/drafts/{draftId}/submit` | Submit for review, or publish at once when review is off. 422 if a check fails. | Publisher |
| POST | `/v1/drafts/{draftId}/approve` | Approve and publish the next version; answers the CAD as published | Reviewer |
| POST | `/v1/drafts/{draftId}/return` | Return to the publisher with a note (required) | Reviewer |
| POST | `/v1/registrations` | The specification's registration request (CAR 13.9.5), below | Publisher |

A draft belongs to the namespace of its identifier, which it needs from the start (`urn:car:<namespace>:<name>`): publishers work on drafts under their namespaces, reviewers and administrators see every draft. An identifier already published starts a change (`baseVersion`, and `changes` lists what differs: a JSON Pointer `path` with `before` and `after`, objects compared field by field and lists whole). There is at most one open draft per authority (409). A save sends `If-Match` with the last `ETag` (`"<revision>"`); a stale one returns 412. Saving clears the earlier checks. The identifier can change until the authority is published or the draft submitted (409 `identifier-fixed`).

`POST /v1/drafts/{draftId}/check` runs six checks and keeps their results with the draft. Each failure names the field (`path`):

| Check | Passes when |
| --- | --- |
| `schema` | The CAD matches the specification's CAD schema and its capability rules, and `scope.limitations` or `scope.exclusions` says what the authority does not cover |
| `identifier` | It has the form `urn:car:<namespace>:<name>` (the namespace a lower-case domain name; the name 1 to 64 letters of either case, digits, `-` and `_`, no `-` at either end, as in `urn:car:rkito.com:7dfF8O6mC0Sy4-tmOzjyx-steering`) and no other authority or open draft uses it. Identifiers are compared exactly, case included. |
| `namespace` | The namespace is registered, its control proved, and the caller may publish under it |
| `endpoint` | Every endpoint answers over HTTPS. One request each: the name is looked up once and every address must be public (no private, loopback, link-local or metadata addresses), no redirect is followed, five seconds at most. Any HTTP answer counts. |
| `selector` | An endpoint another authority also lists has an `authoritySelector` |
| `overlap` | No other active authority in the namespace claims one of its domains (decision 10). A deprecated holder does not count, so a replacement can be drafted. |

Existing overlaps are reported in discovery answers, REST and MCP, in the specification's `warnings`: one line per pair of authorities and domain, naming only authorities the caller can see.

#### Review and publication

A draft is submitted once every check passes (the checks run again on submission). With review on, the default, it waits in the review queue (`in_review`) and cannot be changed; a reviewer approves it or returns it with a note (`returned`), and the publisher changes it and submits again. Nobody approves their own submission (403 `own-submission`). Approving runs the checks again, apart from the reviewer's own right to publish under the namespace, and publishes the draft as the next whole-number version: earlier versions stay as they were. A version published in between, by another route, stops the approval (409 `base-changed`). With review off a draft that passes every check is published on submission. A draft that would change neither the CAD nor its visibility cannot be submitted (409 `no-change`). Submit, approve and return each send `If-Match` with the draft's last `ETag`, so two people acting on one draft cannot both succeed (412). Each version records who published it, its submitter, under the name the identity provider gave then (decision 19).

#### Registration request

`POST /v1/registrations` takes the specification's registration request and answers its registration response. It is a submission like the portal's: through a draft, the six checks and review.

| Request | What happens |
| --- | --- |
| `register` | A new authority (409 `already-registered` if the identifier is registered) |
| `update` with `expectedVersion` | A whole new CAD for a registered authority; nothing is merged. A version other than the current one returns 412 `version-conflict`; an authority not registered 404. |

The answer's status gives its `result`: 202 `pending-review`, 200 `accepted` (review off), or 422 `rejected` with a `validationErrors` entry per failed check (`code` is the check's name). `cadVersion` is the version the CAD is, or will be, published as. A rejected request leaves its draft for the publisher to fix; sending the request again works on the same draft. A change already waiting for review returns 409 `draft-in-review`. The specification's CAD carries `version`, `status`, `verification`, `createdAt` and `updatedAt`, which only the registry writes: they are ignored, and `message` says so (decision 18). `registrationEvidence` is kept with the draft for the reviewer. A new authority registered this way is visible to everyone signed in until its publisher changes that.

### Status and verification

| Method | Path | Purpose | Role |
| --- | --- | --- | --- |
| PUT | `/v1/authorities/{authorityId}/status` | Registration status and availability | Publisher |
| POST | `/v1/authorities/{authorityId}/endpoint-checks` | Check endpoints now, all or `?endpointId=`; answers them with their newest checks. The registry also checks every endpoint hourly. A check never changes status, availability or verification. | Publisher |
| POST | `/v1/authorities/{authorityId}/verifications` | Record a verified claim | Reviewer |
| DELETE | `/v1/authorities/{authorityId}/verifications/{verificationId}` | Revoke it | Reviewer |

A status change sends `If-Match` with the authority's `ETag` (from `GET /v1/authorities/{authorityId}`); a stale one returns 412. It needs no review and publishes no new version, since the description does not change, and it answers the CAD with its new status and `ETag`. Who may move an authority (decision 20):

| From | To | Who |
| --- | --- | --- |
| `active` | `deprecated`, `withdrawn` | Publisher of its namespace |
| `deprecated` | `active`, `withdrawn` | Publisher of its namespace |
| `active`, `deprecated` | `suspended` | Administrator |
| `suspended` | `active`, `deprecated`, `withdrawn` | Administrator |
| `pending` | `active`, `withdrawn` | Administrator |
| `withdrawn` | Nothing: withdrawal is permanent (409 `withdrawn`) | |

A reviewer records a verification of one claim (`publisher-identity`, `registration-ownership`, `authority-identity`, `authority-scope` or `endpoint-control`) with its basis and an optional expiry, against the current version and under this registry's name (`verifiedBy`). Recording a claim again replaces the earlier record; a withdrawn authority is not verified (409). A verification ends when it is revoked, when it expires, or when a new version changes what the claim is about (decision 21): publisher identity follows `publisher`, endpoint control `mcpEndpoints`, authority scope `scope` and `domains`, authority identity `name`; registration ownership is never dropped by a new version. Only verifications in force count, in the CAD's `verification`, in `verifications[]` and in discovery's `verification` and `verifiedClaim` filters. A verification says that one claim was checked, nothing about the quality of the authority's information.

Availability (`operation`: `available`, `unavailable`, `degraded`) is the publisher's to set at any time with the same request. Suspension and withdrawal need a reason (`statusDescription`, 400 `reason-required`), shown to agents and people. A deprecated or withdrawn authority may name its replacement (`replacedBy`, another authority the caller can see that is not withdrawn), and a deprecated one a planned withdrawal date, today or later; both are published under the CAD's extensions as `car:replacedBy` and `car:plannedWithdrawal`. Reinstating drops them. A withdrawn authority keeps its record and every version, is returned by discovery only when asked for (`registration=withdrawn`), offers no endpoints, and is always `unavailable`; its identifier is never used again, by a new registration or a change.

### Administration

| Method | Path | Purpose | Role |
| --- | --- | --- | --- |
| GET | `/v1/namespaces` | Namespaces and proof state | Publisher |
| POST | `/v1/namespaces` | Add one and get its DNS record | Administrator |
| POST | `/v1/namespaces/{namespace}/check` | Check the DNS record | Administrator |
| PUT | `/v1/domains/{domainId}` | Add a domain, or change its name and description | Administrator |
| GET | `/v1/role-assignments` | Role assignments | Administrator |
| POST | `/v1/role-assignments` | Give a group a role | Administrator |
| DELETE | `/v1/role-assignments/{assignmentId}` | Remove it | Administrator |
| GET | `/v1/audit-events` | Search the log, or export it with `Accept: text/csv` | Administrator |
| GET | `/v1/settings` | Read settings, with their `ETag` | Administrator |
| PUT | `/v1/settings` | Change settings, with `If-Match` | Administrator |

A namespace is a domain name of two parts or more, stored in lower case. Adding one returns its TXT record: `_car.<namespace>` with `car-verify=<16 characters>`. A check sets `lastCheckResult` (`found`, `missing`, `mismatch` or `lookup-failed`): found verifies the namespace, and a verified one whose record is gone becomes `failed`. The record is returned until the namespace is verified. Reviewers and administrators list every namespace; a publisher lists only those it may publish under.

A domain's identifier is a URI and never changes: the path's and the body's must be the same (400 `id-mismatch`).

The audit log lists every change newest first: who (`actor`, and `actorName` as it was then), what (`action`), on what (`subject`, and `subjectName`, the authority's current name, when the caller can see it) and when. `q` finds text in the person or what it was on; `group` chooses `published` (drafts, publication, status), `verified` (verifications) or `access` (roles, namespaces, domains, settings, alerts); `actor`, `action`, `subject`, `from` and `to` narrow it further. `Accept: text/csv` exports every match, up to 100,000 events, with a field a spreadsheet would run as a formula started with `'`. Nobody can change or remove an event: the application's database role may only add and read them (N9). Once a day the events older than the retention period (`auditRetentionYears`, 7 by default) are removed, by the one database function allowed to.

Settings are the registry's `name`, `operator` and `contact`, and its policies: `reviewRequired`, `anonymousDiscovery`, `endpointChecks`, `auditRetentionYears` (1 to 100) and `allowedPrivateNetworks`, the private networks endpoint checks may reach (N6). Each network is CIDR inside 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10 or fc00::/7; loopback, link-local (cloud metadata) and reserved space are never reachable (400 `network-not-allowed`, decision 23). A change applies at once on the instance that made it and within five seconds on the others, and the audit log records which settings changed.

### Errors

| Status | Meaning | CAR error code |
| --- | --- | --- |
| 400 | The request is malformed | `invalid-request` |
| 401 | Sign-in required | `publisher-unauthorized` |
| 403 | The role or namespace does not allow this | `publisher-unauthorized` |
| 404 | Not found, or not visible to the caller | `authority-not-found` |
| 409 | Conflicts with the current state, such as an identifier in use | `registration-conflict` |
| 412 | Changed since it was read | `version-conflict` |
| 422 | One or more checks failed | `invalid-cad` |
| 429 | Too many requests; retryable | `registry-unavailable` |
| 500 | The registry could not complete the request | `internal-error` |

The specification has no code for a caller who is not signed in or may not see a private registry, so 401 and 403 use `publisher-unauthorized`.

## CAD fields

The CAD follows the specification's schema exactly; unknown fields are refused. Publishers write the first group. The registry writes the second and refuses those fields from a publisher.

### Written by the publisher

| Field | Required | Content |
| --- | --- | --- |
| `authorityId` | Yes | A URI, permanent. This registry registers `urn:car:{namespace}:{name}`. |
| `name`, `description` | Yes | Plain text |
| `domains[]` | Yes, at least one | `id` (a URI, such as `urn:car:domain:security`), `name`, `description`, optional `vocabulary` |
| `scope` | Yes | `description`, `resourceTypeIds[]` (URIs of the resource types it controls), optional `limitations[]`, `inclusions[]`, `exclusions[]` and `boundaries[]` (`dimension`, `value`) |
| `semanticModel` | Yes | `protocol: "CRP"`, `discovery` (`uri`, `capabilityId`, `endpointIds[]`), `definitionCategories[]`, `semanticModelVersion` |
| `capabilities[]` | Yes | Each canonical CRP capability the authority supports or not. `urn:crp:capability:context-graph` and `urn:crp:capability:context-intent` are always declared. |
| `mcpEndpoints[]` | Yes, at least one | `endpointId`, `uri` (HTTPS), `transport`, `protocolVersions`, `authentication`, `connectionRequirements[]`, `capabilityIds[]` (supported capabilities only), and an `authoritySelector` if shared |
| `protocolSupport` | Yes | `mcp[]` and `crp[]` versions |
| `publisher`, `documentation[]`, `resourceReferences[]` | No | Who maintains it and where to read more |
| `extensions` | No | Keys of the form `prefix:name`. `car:definitionIndex` is the publisher's index of its definitions (`id`, `kind`, `name`, `version`, `lifecycle`), used by text search. |

### Written by the registry

| Field | Content |
| --- | --- |
| `version` | A whole number as text, increased at each publication |
| `status` | `registration` (pending, active, suspended, deprecated, withdrawn), `operation` (available, unavailable, degraded, unknown), and an optional `statusDescription` |
| `verification` | `state` (verified while a recorded claim is in force, else not-verified), `verifiedClaims[]`, `verifierId`, `verifiedAt`, `expiresAt` |
| `createdAt`, `updatedAt` | When the authority was registered, and its last change |
| `extensions["car:replacedBy"]`, `extensions["car:plannedWithdrawal"]` | The replacement and the planned withdrawal date, when set |

Publishers set `visibility` on the draft, outside the CAD. REST reads return it only to the authority’s publishers, reviewers and administrators. A withdrawn authority keeps its CAD, but endpoint retrieval offers none of its endpoints.

## Example: from question to connection

An agent needs the architecture policies that apply to a project.

**1. Discover.** It calls `ca_discover`:

```json
{
  "textQuery": "architecture policy",
  "capabilityIds": ["urn:crp:capability:context-resolution"],
  "protocolRequirements": { "mcp": ["2026-07-28"] }
}
```

**2. Read the result.** It is shortened here:

```json
{
  "results": [
    {
      "authorityId": "urn:car:acme.example:architecture",
      "representation": "complete",
      "sourceRegistry": "https://app.contextauthorityregistry.com",
      "retrievedAt": "2026-12-23T18:00:00.000Z",
      "cad": {
        "name": "Enterprise Architecture Authority",
        "version": "4",
        "status": { "registration": "active", "operation": "available" },
        "verification": { "state": "verified", "verifiedClaims": ["publisher-identity", "endpoint-control"] }
      }
    }
  ],
  "page": { "pageSize": 25, "hasMore": false }
}
```

The scope claim is not in `verifiedClaims`, so the agent should treat it as declared only.

**3. Get the endpoint.** It calls `ca_endpoints` with the identifier:

```json
{
  "authorityId": "urn:car:acme.example:architecture",
  "retrievedAt": "2026-12-23T18:00:01.000Z",
  "endpoints": [
    {
      "endpointId": "primary",
      "uri": "https://context.acme.example/architecture/mcp",
      "transport": "streamable-http",
      "protocolVersions": { "mcp": ["2026-07-28", "2025-11-25"], "crp": ["0.1"] },
      "authentication": { "required": true, "schemes": ["oauth2"] },
      "connectionRequirements": ["OAuth scopes: architecture.read"]
    }
  ]
}
```

**4. Connect.** The agent validates the endpoint, signs in to the authority and reads its semantic model through CRP. The registry takes no further part.
