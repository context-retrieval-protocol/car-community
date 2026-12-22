# API specification

Agents use the MCP server at `/mcp`. The portal and automation use REST under `/v1`. Both return the same objects. The full machine-readable contract is in two companion files: [`car-openapi.yaml`](../../contracts/car-openapi.yaml) (OpenAPI 3.1) and [`car-mcp-tools.json`](../../contracts/car-mcp-tools.json).

## Conventions

- **Sign-in:** OAuth bearer tokens with the scopes `car.read`, `car.publish`, `car.review` and `car.admin`. A scope never exceeds the caller’s role.
- **Identifiers in paths:** percent-encode the URN, for example `/v1/authorities/urn%3Acar%3Aacme.example%3Aarchitecture`.
- **Paging:** `limit` (25 by default, 100 at most) and `cursor`. Every list returns `completeness`. When it is `partial`, `nextCursor` is present.
- **Concurrent edits:** updates to drafts, status and settings need `If-Match` with the last `ETag`. A stale one returns 412.
- **Errors:** `application/problem+json` (RFC 9457), with a stable `code` and a list of failed checks.
- **Hidden items:** an authority the caller may not see returns 404, the same as one that does not exist.

## MCP tools

The server follows [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/changelog), which has no sessions or handshake. It implements `server/discover`, requires the `Mcp-Method` and `Mcp-Name` headers, and returns tools in a fixed order. All four tools are read-only.

| Tool | Input | Output |
| --- | --- | --- |
| `ca_discover` | `query`, `domain`, `authorityId`, `mcpVersion`, `crpVersion`, `registration[]`, `operation`, `definitionCategory`, `verifiedClaim`, `limit`, `cursor`. All optional. | `items[]` of summaries, `completeness`, `nextCursor` |
| `ca_describe` | `authorityId` (required), `version` | The full CAD |
| `ca_endpoints` | `authorityId` (required) | `endpoints[]`, `checks[]`, `status`, `cadVersion` |
| `ca_list_domains` | `limit`, `cursor` | `items[]` of domains, `completeness`, `nextCursor` |

- Each summary carries the identifier, name, scope, matched fields, status, semantic model reference, verified claims, origin and a link to the CAD.
- Results come back as structured content that matches the tool’s output schema.
- An unknown identifier returns a tool error with the code `authority_not_found`. A failed search returns `discovery_failed`, never an empty list.
- `completeness` describes the result set. It is separate from MCP’s own `resultType`.

## REST endpoints

There are 28 operations. Roles are cumulative, from Reader up to Administrator.

### Discovery

| Method | Path | Purpose | Role |
| --- | --- | --- | --- |
| GET | `/v1/authorities` | Find authorities. Same filters as `ca_discover`, plus `sort`. | Reader |
| GET | `/v1/authorities/{authorityId}` | One CAD, current or `?version=` | Reader |
| GET | `/v1/authorities/{authorityId}/endpoints` | Connection details | Reader |
| GET | `/v1/authorities/{authorityId}/versions` | Published versions | Reader |
| GET | `/v1/domains` | Domains | Reader |

With anonymous discovery on, these also work without sign-in for authorities visible to anyone.

### Drafts and review

| Method | Path | Purpose | Role |
| --- | --- | --- | --- |
| GET | `/v1/drafts` | My drafts. `?state=in_review` is the review queue. | Publisher |
| POST | `/v1/drafts` | Start a new authority or a change | Publisher |
| GET | `/v1/drafts/{draftId}` | A draft with its checks and differences | Publisher |
| PUT | `/v1/drafts/{draftId}` | Save | Publisher |
| DELETE | `/v1/drafts/{draftId}` | Discard | Publisher |
| POST | `/v1/drafts/{draftId}/check` | Run the checks | Publisher |
| POST | `/v1/drafts/{draftId}/submit` | Submit. 422 if a check fails. | Publisher |
| POST | `/v1/drafts/{draftId}/approve` | Approve and publish | Reviewer |
| POST | `/v1/drafts/{draftId}/return` | Return with a note | Reviewer |

### Status and verification

| Method | Path | Purpose | Role |
| --- | --- | --- | --- |
| PUT | `/v1/authorities/{authorityId}/status` | Registration status and availability | Publisher |
| POST | `/v1/authorities/{authorityId}/endpoint-checks` | Check endpoints now | Publisher |
| POST | `/v1/authorities/{authorityId}/verifications` | Record a verified claim | Reviewer |
| DELETE | `/v1/authorities/{authorityId}/verifications/{verificationId}` | Revoke it | Reviewer |

### Administration

| Method | Path | Purpose | Role |
| --- | --- | --- | --- |
| GET | `/v1/namespaces` | Namespaces and proof state | Publisher |
| POST | `/v1/namespaces` | Add one and get its DNS record | Administrator |
| POST | `/v1/namespaces/{namespace}/check` | Check the DNS record | Administrator |
| PUT | `/v1/domains/{domainId}` | Add or change a domain | Administrator |
| GET | `/v1/role-assignments` | Role assignments | Administrator |
| POST | `/v1/role-assignments` | Give a group a role | Administrator |
| DELETE | `/v1/role-assignments/{assignmentId}` | Remove it | Administrator |
| GET | `/v1/audit-events` | Search the log, or export with `Accept: text/csv` | Administrator |
| GET | `/v1/settings` | Read settings | Administrator |
| PUT | `/v1/settings` | Change settings | Administrator |

### Errors

| Status | Meaning |
| --- | --- |
| 400 | The request is malformed |
| 401 | Sign-in required |
| 403 | The role or namespace does not allow this |
| 404 | Not found, or not visible to the caller |
| 409 | Conflicts with the current state, such as an identifier in use |
| 412 | Changed since it was read |
| 422 | One or more checks failed |
| 429 | Too many requests |

## CAD fields

Publishers write the first group. The registry writes the second and rejects those fields in a draft.

### Written by the publisher

| Field | Required | Content |
| --- | --- | --- |
| `authorityId` | Yes | `urn:car:{namespace}:{name}`, permanent |
| `name`, `description` | Yes | Plain text |
| `domains[]` | Yes, at least one | `id`, `name`, `description` |
| `scope` | Yes | `description`, `limitations[]` and optional `boundaries[]`. An empty `limitations` states that there are none. |
| `semanticModel` | Yes | `protocol`, `crpVersions[]`, `entryRef`, `endpointIds[]`, `definitionCategories[]` and an optional `index[]` |
| `mcpEndpoints[]` | Yes, at least one | `id`, `uri` (HTTPS), `transport`, `mcpVersions[]`, `crpVersions[]`, `authentication`, and a `selector` if shared |
| `protocolSupport` | Yes | `mcp[]` and `crp[]` versions |
| `publisher`, `documentation[]`, `resourceReferences[]` | No | Who maintains it and where to read more |
| `extensions` | No | Namespaced keys, such as `example.com/field` |

### Written by the registry

| Field | Content |
| --- | --- |
| `version` | A whole number as text, increased at each publication |
| `status` | `registration` (active, deprecated, withdrawn), `operation` (available, unavailable), and an optional reason, replacement and withdrawal date |
| `verification[]` | Claim, basis, verifier, dates and the CAD version checked |
| `origin` | Whether it was registered here or came from another registry, and which one |
| `lastUpdated` | Time of the last change |

Publishers set `visibility` on the draft, outside the CAD. Reads return it only to the authority’s publishers, reviewers and administrators.

## Example: from question to connection

An agent needs the architecture policies that apply to a project.

**1. Discover.** It calls `ca_discover`:

```json
{
  "query": "architecture policy",
  "mcpVersion": "2026-07-28",
  "operation": "available"
}
```

**2. Read the result.** It is shortened here:

```json
{
  "items": [
    {
      "authorityId": "urn:car:acme.example:architecture",
      "name": "Enterprise Architecture Authority",
      "version": "4",
      "status": { "registration": "active", "operation": "available" },
      "verifiedClaims": ["publisher-identity", "endpoint-control"],
      "matchedOn": ["description", "semanticModel.index"]
    }
  ],
  "completeness": "complete"
}
```

The scope claim is not in `verifiedClaims`, so the agent should treat it as declared only.

**3. Get the endpoint.** It calls `ca_endpoints` with the identifier:

```json
{
  "authorityId": "urn:car:acme.example:architecture",
  "cadVersion": "4",
  "status": { "registration": "active", "operation": "available" },
  "endpoints": [
    {
      "id": "primary",
      "uri": "https://context.acme.example/architecture/mcp",
      "transport": "streamable-http",
      "mcpVersions": ["2026-07-28", "2025-11-25"],
      "crpVersions": ["0.1"],
      "authentication": { "type": "oauth2", "scopes": ["architecture.read"] }
    }
  ]
}
```

**4. Connect.** The agent validates the endpoint, signs in to the authority and reads its semantic model through CRP. The registry takes no further part.
