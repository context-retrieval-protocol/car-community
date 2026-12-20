# CAR Community

An open-source, community-maintained implementation of the [Context Authority Registry (CAR) specification](https://github.com/context-retrieval-protocol/car-specification), licensed under the [Apache License 2.0](LICENSE).

> **Status:** Implementation has not started. This repository contains no functional code yet. It does not claim conformance to CAR; conformance will be claimed only after the implementation has been tested against a released version of the specification.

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

The Dockerfile and Docker Compose files will be added together with the first working code.

## Repository layout

| Folder | Contents |
|---|---|
| [`src/`](src/) | Source code |
| [`tests/`](tests/) | Automated tests |
| [`config/`](config/) | Configuration |
| [`docs/`](docs/) | Configuration, deployment and dependency license documentation |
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
