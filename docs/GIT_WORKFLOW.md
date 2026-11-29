# Git Workflow

Threadmark uses Git Flow to keep ongoing development separate from production-ready releases.

## Long-lived branches

- `main` contains production-ready code. Merge to it only for releases or production hotfixes.
- `develop` is the integration branch for completed feature work and the source for the next release.

## Short-lived branches

Create each branch from the indicated base and merge it back through a pull request:

| Branch | Create from | Merge into | Purpose |
| --- | --- | --- | --- |
| `feature/<short-description>` | `develop` | `develop` | New functionality or other planned work |
| `release/<version>` | `develop` | `main` and `develop` | Stabilize and prepare a release |
| `hotfix/<short-description>` | `main` | `main` and `develop` | Urgent production fixes |

Use lowercase kebab-case descriptions, such as `feature/vault-init` or `hotfix/crash-on-open`.

## Pull requests and issue work

- Do issue work on a dedicated feature branch; do not commit feature work directly to `main` or `develop`.
- Open pull requests for review and CI before merging. Feature pull requests target `develop`.
- Release and hotfix pull requests target `main`; merge the resulting changes back into `develop` so the branches stay in sync.
- Keep each branch focused on one issue or release. Reference the related issue in the pull request.
- Delete short-lived branches after merge when repository permissions allow.

Repository branch protections and the initial `develop` branch must be configured in GitHub separately; this document describes the intended workflow but does not enforce it.
