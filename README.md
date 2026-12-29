# CAR Community

An open-source, community-maintained implementation of the [Context Authority Registry (CAR) specification](https://github.com/context-retrieval-protocol/car-specification), licensed under the [Apache License 2.0](LICENSE).

> **Status:** Implementation has started. Discovery is served over REST (`/v1/authorities`, `/v1/domains`) and to agents over MCP (`/mcp`: `ca_discover`, `ca_describe`, `ca_endpoints`, `ca_list_domains`), in the CAR specification's JSON Schemas (CAD and registry interface, schema version 0.12; `/v1/registry` lists them); the portal shows the same discovery at `/` (Authorities, each authority’s overview, endpoints, semantic model, history and description, Domains, Connect an agent). People sign in with the organization's OpenID Connect provider and agents with OAuth access tokens; administrators map the provider's groups to the four roles on the Access page. Once signed in, a person sees their organization under the portal's title, and their Account panel (from their name at the foot of the menu) shows their email, role and the groups it comes from, the provider they signed in with, when the session began and ends, and Sign out. Administrators add the namespaces authorities are registered under and prove control of each with a DNS record, on the Namespaces page. Publishers prepare a registration on the Register page, where six checks run as they type (schema, identifier, namespace control, endpoints answering, shared-endpoint selectors, and no second active authority for a domain in a namespace), save it as a draft and submit it; Edit on an authority's page starts a change. Reviewers approve or return submissions on the Reviews page, and approval publishes the next version; each authority's History shows what every version changed. Publishers deprecate, reinstate or withdraw an authority, and set its availability, with Change status; administrators may suspend one. Reviewers record and revoke verifications of single claims, which a new version drops when it changes what they are about. The registry checks every endpoint each hour (publishers can check one now) and every verified namespace each day, alerting administrators when one fails. Administrators search and export the audit log, add domains, and set the registry's name and policies on the Settings page. Agents and scripts can register with the specification's registration request (`POST /v1/registrations`). The registry can be served at the root of a host or under a path of one. Each merge to `main` publishes the image `ghcr.io/context-retrieval-protocol/car-community`; [docs/deployment.md](docs/deployment.md) says how to run it and check a deployment.

## Conformance

The CAR specification has no released version yet, so this registry does not claim conformance to CAR. It is tested against [Working Draft 0.12](https://github.com/context-retrieval-protocol/car-specification/releases/tag/draft-0.12) (28 December 2026; schema version 0.12): [`server/tests/conformance`](server/tests/conformance/) has one test for each MUST in section 20.1, "CAR-Compatible Registry" (item 13 applies only to a registry that offers CA Provider provisioning, which this one does not), checking answers through REST and MCP against the specification's own JSON Schemas, and all of them pass on every change (`npm run test:conformance` in `server`). Conformance will be claimed only against a released version of the specification, once these tests have been brought up to it.

Every page of the portal has been checked against WCAG 2.2 AA ([docs/accessibility.md](docs/accessibility.md)). With 10,000 authorities at 50 requests a second, discovery answers within 47 ms and a lookup within 10 ms at the 95th percentile on a development machine, inside the targets of 300 ms and 100 ms ([docs/operations.md](docs/operations.md#load-test)).

## Goals

CAR Community is intended to be an independently useful registry that anyone can deploy and operate, not merely a demonstration. It is vendor-neutral and does not require rkito products or services. Planned capabilities:

- Independent deployment, packaged with Docker, with Docker Compose where appropriate.
- Context Authority registration.
- Context Authority Description management.
- Context Authority discovery.
- Filtering by declared domains, resource types, scope and capabilities.
- An MCP server interface so agents can interact with the registry directly.
- Discovery of registered Context Authority endpoints.
- Basic registry administration.
- Authentication and access control suited to the deployment model.
- Automated tests.
- Configuration and deployment documentation.
- Versioning and release management.

## Run it locally

You need Docker. From the repository root:

```bash
docker compose -f docker/docker-compose.yml up --build
```

This starts PostgreSQL, Keycloak (sign-in for local development), runs the database migrations, imports the example authorities and starts the registry at http://localhost:8480. `/healthz` answers while the process runs; `/readyz` answers while the database and the job worker do.

To work on the code, see [DEVELOPING.md](DEVELOPING.md). Configuration is described in [docs/configuration.md](docs/configuration.md), deployment in [docs/deployment.md](docs/deployment.md), and backups, restores and the load test in [docs/operations.md](docs/operations.md). How the parts fit together is in [docs/architecture.md](docs/architecture.md). Programs that build on the registry can use the server as a library ([DEVELOPING.md](DEVELOPING.md#building-on-the-server)), limit their own API clients to some authorities with a reach, let some authorities be found by everyone whatever their visibility, serve discovery alone over a search of their own (a directory across registries), hold a namespace for someone else (barred to every other caller, or only some names in it for one), require a claim of every sign-in and token (a provider shared by many organizations), and add pages to the portal ([DEVELOPING.md](DEVELOPING.md#the-portal-as-a-library)).

## Repository layout

| Folder | Contents |
|---|---|
| [`contracts/`](contracts/) | The CAR specification's JSON Schemas and the REST and MCP contracts built on them |
| [`server/`](server/) | The registry service: REST API, MCP server, jobs, database schema and tests |
| [`portal/`](portal/) | The web portal |
| [`docker/`](docker/) | Image and local Docker Compose stack |
| [`config/`](config/) | Configuration |
| [`docs/`](docs/) | The [specification](docs/specification/) this implementation follows, and architecture, configuration, deployment, operations, accessibility and dependency license documentation |
| [`examples/`](examples/) | Examples |
| [`scripts/`](scripts/) | Development and release scripts |

## Versioning and releases

Releases follow [Semantic Versioning](https://semver.org/), are tagged (`vMAJOR.MINOR.PATCH`) and published as GitHub releases with release notes. Each release states which CAR specification version it is compatible with.

## Commercial use

The Apache License 2.0 permits commercial use, modification, distribution and proprietary extensions. Anyone may deploy their own hosted registry based on this implementation. A commercial registry with additional enterprise capabilities is offered at https://registry.contextretrievalprotocol.io; it is not the exclusive implementation of CAR.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Every commit must be signed off under the [Developer Certificate of Origin](DCO). Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## License

Copyright 2026 rkito and contributors. Licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE).
