# CAR Community

An open-source, community-maintained implementation of the [Context Authority Registry (CAR) specification](https://github.com/context-retrieval-protocol/car-specification), licensed under the [Apache License 2.0](LICENSE).

> **Status:** Implementation has started. Discovery is served over REST (`/v1/authorities`, `/v1/domains`) and to agents over MCP (`/mcp`: `ca_discover`, `ca_describe`, `ca_endpoints`, `ca_list_domains`), in the CAR specification's JSON Schemas (CAD and registry interface, schema version 0.10; `/v1/registry` lists them); the portal shows the same discovery at `/` (Authorities, each authority’s overview, endpoints, semantic model, history and description, Domains, Connect an agent). People sign in with the organization's OpenID Connect provider and agents with OAuth access tokens; administrators map the provider's groups to the four roles on the Access page. Administrators add the namespaces authorities are registered under and prove control of each with a DNS record, on the Namespaces page. Publishers prepare a registration on the Register page, where six checks run as they type (schema, identifier, namespace control, endpoints answering, shared-endpoint selectors, and no second active authority for a domain in a namespace), save it as a draft and submit it; Edit on an authority's page starts a change. Reviewers approve or return submissions on the Reviews page, and approval publishes the next version; each authority's History shows what every version changed. Publishers deprecate, reinstate or withdraw an authority, and set its availability, with Change status; administrators may suspend one. Reviewers record and revoke verifications of single claims, which a new version drops when it changes what they are about. The registry checks every endpoint each hour (publishers can check one now) and every verified namespace each day, alerting administrators when one fails. Administrators search and export the audit log, add domains, and set the registry's name and policies on the Settings page. Agents and scripts can register with the specification's registration request (`POST /v1/registrations`). Each merge to `main` publishes the image `ghcr.io/context-retrieval-protocol/car-community`; [docs/deployment.md](docs/deployment.md) says how to run it and check a deployment. It does not claim conformance to CAR; conformance will be claimed only after the implementation has been tested against a released version of the specification.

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

To work on the code, see [DEVELOPING.md](DEVELOPING.md). Configuration is described in [docs/configuration.md](docs/configuration.md) and deployment in [docs/deployment.md](docs/deployment.md).

## Repository layout

| Folder | Contents |
|---|---|
| [`contracts/`](contracts/) | The CAR specification's JSON Schemas and the REST and MCP contracts built on them |
| [`server/`](server/) | The registry service: REST API, MCP server, jobs, database schema and tests |
| [`portal/`](portal/) | The web portal |
| [`docker/`](docker/) | Image and local Docker Compose stack |
| [`config/`](config/) | Configuration |
| [`docs/`](docs/) | The [specification](docs/specification/) this implementation follows, and configuration, deployment and dependency license documentation |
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
