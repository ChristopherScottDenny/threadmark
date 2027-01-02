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

1. On a preparation branch from the latest `develop`, run `git fetch origin --tags` and `pnpm changelog:preview`. Choose the version manually, set `[workspace.package].version` in the root `Cargo.toml`, then run `pnpm version:sync` and `pnpm changelog`. Review the dated section in [CHANGELOG.md](../CHANGELOG.md) and include it with the manifest and lockfile updates in the PR to `develop`. Make sure `develop` is green.
2. Open a pull request from `develop` into `main` and merge it with a **merge commit** (no squash or rebase, so `main` stays an ancestor-compatible history of `develop`).
3. Tag the resulting `main` commit `vX.Y.Z` (for example `git tag -a v0.2.0 -m "v0.2.0" && git push origin v0.2.0`). The [release workflow](../.github/workflows/release-cli.yml) checks that the tag matches the workspace version and calls the [desktop workflow](../.github/workflows/release-desktop.yml). A single publish job uploads all 12 assets once every build succeeds.

### Numbered release candidates

1. In GitHub Actions select **Create Release Candidate → Run workflow**.
   Choose `develop` and enter the intended stable version, for example `0.5.0`.
   You can also run `gh workflow run release-candidate.yml --ref develop -f version=0.5.0`.
2. Check the run summary for the reserved tag. The first run uses `v0.5.0-rc.1`.
   Each new run adds one to the highest existing RC number for that version.
   Leave previous tags in place. The workflow rejects targets already released.
3. Follow the separate **Threadmark Release** run for that tag. It tests the tagged
   commit, audits dependencies, builds the 12 CLI and desktop assets, and publishes
   a GitHub prerelease. The latest stable download and stable docs stay unchanged.

The workflow creates a commit only on the tag with synchronized versions and
a dated snapshot of the changelog preview. If the target already has prepared
notes, it reuses them. Neither branch advances. About and Release Notes identify
the candidate. Windows and macOS installer metadata uses the numeric target
version, so testers may need to uninstall a candidate before installing another
build of that version. Back up vaults before testing.

If a build fails, rerun failed jobs in **Threadmark Release**. If dispatch failed
after the tag was pushed, run `gh workflow run release-cli.yml --ref v0.5.0-rc.1`
with the reserved tag. For code fixes, merge to `develop` and create a new RC.
Follow the normal stable release steps above when testing is complete.

### Review release notes

The preview uses the pinned git-cliff configuration in [cliff.toml](../cliff.toml)
and the commits after the most recent release. Use a full clone with tags.
The initial v0.5 draft has a `reviewed-through` comment marking the last
commit already covered by hand. Preparation removes it automatically.

On each push to `develop`, the frontend CI job uploads a `changelog-preview`
artifact. Review the draft for duplicate entries, group related features, add
highlights and migration guidance, and check the UTC date before tagging.
Legacy subjects appear under Changed. See the [prefix guide](../CONTRIBUTING.md#write-a-release-note).

`pnpm changelog` writes a new section once per version. Edit that section
directly for any late changes. Run `pnpm changelog:check` and inspect
`node scripts/changelog.mjs --notes vX.Y.Z` with the actual tag name.
The release PR and tag checks require a matching latest section and an
empty Unreleased section. The tag workflow publishes those reviewed notes
with the source and license notice. The documentation site shows the
history through each selected release. Next also shows the maintained
Unreleased section.

### Stable release emails

After a stable tag publishes all assets, a separate job sends the reviewed notes
and download link to all [Threadmark subscribers](https://buttondown.com/threadmark).
RCs and development builds skip email. Preview a dated entry locally with
`node scripts/release-email.mjs v0.4.0`. Preview mode makes no network requests.

Store a Buttondown key with email creation and sending permissions in the
`BUTTONDOWN_API_KEY` Actions secret. Missing credentials skip delivery with a
warning. Email errors leave the GitHub release intact. Before retrying a failed
announcement, check Buttondown for the version slug (for example
`threadmark-v0-5-0`). Retries reuse the same slug and idempotency key.

### Desktop distribution

CI builds the same macOS, Windows and Linux installers without release credentials. Release signing is optional. Configure these GitHub Actions secrets for tag builds only. Never commit certificates or passwords.

- **macOS** uses `APPLE_CERTIFICATE` (base64 Developer ID Application P12), `APPLE_CERTIFICATE_PASSWORD` and `APPLE_SIGNING_IDENTITY`. For notarization add `APPLE_ID`, `APPLE_PASSWORD` (app-specific) and `APPLE_TEAM_ID` together. Without credentials, the build uses an ad hoc signature for local testing. Use Developer ID signing and notarization for public Mac distribution. See [Tauri macOS signing](https://v2.tauri.app/distribute/sign/macos/).
- **Windows** uses `WINDOWS_CERTIFICATE` (base64 PFX with an exportable signing key) and `WINDOWS_CERTIFICATE_PASSWORD`. The workflow imports it into the ephemeral runner's user certificate store, signs both installers and verifies their signatures. Without credentials the installers are unsigned. See [Tauri Windows signing](https://v2.tauri.app/distribute/sign/windows/).
- **Linux** produces an AppImage and Debian package. No package signing is configured.

The build rejects partial credential sets. Repository secrets are supplied only to the tag workflow, so restrict who may push release tags.

## Hotfixes

1. Branch `hotfix/<short-description>` from `main`. Commit the fix, select the patch version, and follow the same version sync and changelog preparation steps before opening a PR into `main`.
2. After merging, tag a patch release `vX.Y.Z` on `main`.
3. Open a pull request from `main` into `develop` (back-merge) to carry the fix forward.

## Pull requests and issue work

- Do issue work on a dedicated feature branch; do not commit feature work directly to `main` or `develop`.
- Open pull requests for review and CI before merging. Feature pull requests target `develop`.
- On opening a pull request, GitHub Actions mentions the repository owner once so even self-authored PRs can appear in the owner’s notifications. The workflow never checks out contributor code.
- Every pull request must pass the `CLAAssistant` check. Contributors sign by posting the exact phrase requested by the bot; signatures are stored on the unprotected `cla-signatures` branch. Keep that branch unprotected so the workflow can record signatures, and require `CLAAssistant` in branch protection for both `develop` and `main`.
- Hotfix pull requests target `main`; afterwards open a back-merge pull request from `main` into `develop` so the branches stay in sync.
- Keep each branch focused on one issue. Reference the related issue (`Closes`/`Fixes`/`Refs #N`) in the pull request. Release pull requests (`develop` → `main`) and Dependabot pull requests (`dependabot/*` → `develop`, same repository only) are exempt from the issue reference.
- Before opening a pull request, fetch the target branch and run `scripts/pr-checklist.sh --base-ref origin/develop` for feature work or `scripts/pr-checklist.sh --base-ref origin/main` for a hotfix. Resolve failures and install required tools before opening the PR.
- Create a PR from a clean, committed branch with `python3 scripts/create_pr.py`. The script selects the base from the branch name, fills the repository template, validates the branch and issue reference, then pushes and creates the PR. Use `--dry-run` to review the generated body before pushing. For example:

  ```bash
  python3 scripts/create_pr.py \
    --title "Add scene navigation" \
    --issue 123 \
    --summary "Add scene navigation to the editor." \
    --change "Allow selecting scenes from the chapter explorer." \
    --test-result "pnpm build — passed" \
    --docs-status updated \
    --dry-run
  ```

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
| `ci-success` | `ci.yml` (requires Rust tests, audit and coverage, frontend checks, desktop tests and coverage, plus packaging on develop PRs) |
| `branch-policy` | `branch-policy.yml` |
| `repo-hygiene` | `repo-hygiene.yml` |
| `dependency-audit` | `dependency-audit.yml` |
| `CLAAssistant` | `cla.yml` |

Require `ci-success` rather than individual matrix jobs so the matrix can change without editing protection rules. `Cargo.lock` is committed and CI builds with `--locked`.

On pull requests into `main`, Rust and Tauri tests use Intel macOS runners
for the Mac checks. CLI and desktop installer builds run separately and are
advisory. A queued, cancelled, or failed package build does not delay
`ci-success`. Review any failures before tagging a release. Pull requests into
`develop` still require desktop packaging.

For version tags, publication waits for tests, coverage, dependency checks,
repository hygiene, and all CLI and desktop packages. Branch policy and CLA
checks apply at PR time. The release job verifies all 12 assets before publishing.

The initial `develop` branch must be created in GitHub separately; workflows validate branch names and targets, but only branch protection enforces them.

## Branch cleanup policy

- Enable GitHub's **Automatically delete head branches** repository setting so merged pull request branches are removed automatically.
- Keep `main` and `develop`; feature and hotfix branches are temporary.
- Delete temporary branches after their pull request is merged. For a closed, unmerged pull request, confirm the work is no longer needed before deleting its branch.
- Review temporary branches without open pull requests regularly. Delete branches whose work has been merged or abandoned, and check with the owner before deleting unmerged work.
- Do not delete a branch while an open pull request depends on it.

The automatic deletion setting is managed in GitHub under **Settings → General → Pull Requests → Automatically delete head branches**.
