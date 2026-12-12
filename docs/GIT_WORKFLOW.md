# Git Workflow

Threadmark uses two long-lived branches, `develop` and `main`, with short-lived feature and hotfix branches. There are no `release/*` branches.

## Long-lived branches

- `main` contains production-ready code. It accepts pull requests only from `develop` (releases) and `hotfix/*` (production fixes).
- `develop` is the integration branch for completed feature work and the source for the next release.

## Short-lived branches

Create each branch from the indicated base and merge it back through a pull request:

| Branch | Create from | Merge into | Purpose |
| --- | --- | --- | --- |
| `feature/<short-description>` | `develop` | `develop` | New functionality or other planned work |
| `hotfix/<short-description>` | `main` | `main`, then back-merge `main` into `develop` | Urgent production fixes |

Use lowercase kebab-case descriptions, such as `feature/vault-init` or `hotfix/crash-on-open`.

Before creating a feature branch, fetch the current remote `develop` and branch
from `origin/develop`, rather than a potentially stale local `develop`:

```bash
git fetch origin develop
git switch --create feature/<short-description> origin/develop
```

## Releases

1. Make sure `develop` is green and contains everything for the release.
2. Open a pull request from `develop` into `main` and merge it with a **merge commit** (no squash or rebase, so `main` stays an ancestor-compatible history of `develop`).
3. Tag the resulting `main` commit `vX.Y.Z` (for example `git tag -a v0.2.0 -m "v0.2.0" && git push origin v0.2.0`). The release workflow (`release.yml`, added later) triggers on `v*` tags.

## Hotfixes

1. Branch `hotfix/<short-description>` from `main` and open a pull request into `main`.
2. After merging, tag a patch release `vX.Y.Z` on `main`.
3. Open a pull request from `main` into `develop` (back-merge) to carry the fix forward.

## Pull requests and issue work

- Do issue work on a dedicated feature branch; do not commit feature work directly to `main` or `develop`.
- Open pull requests for review and CI before merging. Feature pull requests target `develop`.
- Hotfix pull requests target `main`; afterwards open a back-merge pull request from `main` into `develop` so the branches stay in sync.
- Keep each branch focused on one issue. Reference the related issue (`Closes`/`Fixes`/`Refs #N`) in the pull request. Release pull requests (`develop` → `main`) and Dependabot pull requests (`dependabot/*` → `develop`, same repository only) are exempt from the issue reference.
- Before opening a pull request, fetch the target branch and run `scripts/pr-checklist.sh --base-ref origin/develop` for feature work or `scripts/pr-checklist.sh --base-ref origin/main` for a hotfix. Resolve failures and install required tools before opening the PR.
- Delete short-lived branches after merge when repository permissions allow.

## Branch protection

Branch protection cannot be set from files in the repository; configure it in GitHub (Settings → Branches / Rules) for both `develop` and `main`. `main` additionally accepts pull requests only from `develop` and `hotfix/*` heads (enforced by the `branch-policy` check, which must be required):

- Require a pull request before merging. While there is only one maintainer, do not require approvals or code owner review: GitHub does not allow authors to approve their own pull requests. The maintainer can review the changes and merge after the required checks pass.
- Require conversation resolution.
- Require status checks to pass and require branches to be up to date before merging.
- Block force pushes and branch deletion; restrict direct pushes (include administrators).

When another eligible code owner is available, add them to `.github/CODEOWNERS` and require at least one approval, code owner review, and dismissal of stale approvals on new commits.

Required status checks (identical for `develop` and `main`):

| Check | Workflow |
| --- | --- |
| `ci-success` | `ci.yml` (rolls up the Rust matrix and the optional frontend job) |
| `branch-policy` | `branch-policy.yml` |
| `repo-hygiene` | `repo-hygiene.yml` |
| `dependency-audit` | `dependency-audit.yml` |

Require `ci-success` rather than individual matrix jobs so the matrix can change without editing protection rules. `Cargo.lock` is committed and CI builds with `--locked`.

The initial `develop` branch must be created in GitHub separately; workflows validate branch names and targets, but only branch protection enforces them.

## Branch cleanup policy

- Enable GitHub's **Automatically delete head branches** repository setting so merged pull request branches are removed automatically.
- Keep `main` and `develop`; feature and hotfix branches are temporary.
- Delete temporary branches after their pull request is merged. For a closed, unmerged pull request, confirm the work is no longer needed before deleting its branch.
- Review temporary branches without open pull requests regularly. Delete branches whose work has been merged or abandoned, and check with the owner before deleting unmerged work.
- Do not delete a branch while an open pull request depends on it.

The automatic deletion setting is managed in GitHub under **Settings → General → Pull Requests → Automatically delete head branches**.
