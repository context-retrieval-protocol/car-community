# Contributing to CAR Community

Thank you for your interest. Contributions are welcome from industry organizations, academic institutions, researchers, developers and independent contributors.

## How changes are made

- Discuss ideas and questions in [Discussions](../../discussions) or an issue.
- Submit changes as pull requests against `main`. All changes reach `main` through pull requests.
- Changes to behaviour defined by the CAR specification should reference the relevant specification section or proposal.
- Add or update automated tests with every change to behaviour.

## Licensing of contributions

This project is licensed under the [Apache License 2.0](LICENSE). By contributing, you agree that your contribution is licensed under the Apache License 2.0. You keep the copyright in your original contributions.

When adding a third-party dependency, add it with its license to [docs/dependency-licenses.md](docs/dependency-licenses.md). Only add dependencies whose licenses are compatible with the Apache License 2.0.

## Developer Certificate of Origin (DCO)

Every commit in a pull request must be signed off under the [Developer Certificate of Origin 1.1](DCO). Sign off with:

```bash
git commit -s -m "Describe contribution"
```

The commit then contains:

```text
Signed-off-by: Contributor Name <contributor@example.com>
```

The sign-off certifies that you have the right to submit the contribution under the project license. It does not transfer copyright. A DCO check runs on every pull request, and pull requests with unsigned commits cannot be merged. To sign off earlier commits, run `git rebase --signoff main` and force-push your branch.

There is no Contributor License Agreement.

## Contributions on behalf of an employer or institution

If you contribute as part of your employment or for an institution, make sure you are authorized by your employer or institution to make the contribution under the Apache License 2.0.

## Releases

Releases follow [Semantic Versioning](https://semver.org/). A release is a tag `vMAJOR.MINOR.PATCH` on `main` with a GitHub release whose notes list the changes and the compatible CAR specification version.

## Code of conduct

All participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
