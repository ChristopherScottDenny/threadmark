# Contributing to Threadmark

Writers, editors, testers, and developers are welcome. A short example of a
writing task that went wrong can be as useful as a patch.

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). If you suspect a
security vulnerability, use the [private reporting instructions](SECURITY.md).

## Report a bug or suggest a change

Search [existing issues](https://github.com/ChristopherScottDenny/threadmark/issues)
first. For a bug, include your operating system, Threadmark version or commit,
steps to reproduce, and what you expected and observed. For a feature, describe
the writing task and where the current workflow gets in the way.

Use invented prose and names in examples. Check screenshots and logs for
private text, file paths, and credentials. If saving failed, preserve a copy
of your work before trying to reproduce the problem in a separate vault.

## Prepare a change

1. Find or open an issue. Discuss changes to vault formats or editing behavior
   before starting a large patch.
2. Read the [developer guide](docs/DEVELOPMENT.md) for setup and tests.
   Review the [vault schema](docs/SCHEMA.md) before changing file formats.
3. Start a focused branch from the latest `develop`. These commands assume
   `origin` points to the Threadmark repository. If you cloned a fork, use
   the upstream remote for fetching, branching, and the checklist base.

```bash
git fetch origin develop
git switch --create feature/short-description origin/develop
```

Keep manuscripts readable as Markdown with YAML frontmatter. Keep credentials,
local indexes, and personal vaults out of commits. Add regression tests for
behavior changes and update the relevant [writer](docs/WRITING.md) or
[CLI](docs/CLI.md) guide when a workflow changes.

## Write a release note

Use a Conventional Commit subject for new commits and the feature or hotfix
PR title. Describe what the writer can do or what problem was fixed.
For example, `fix(editor): Keep the selection after saving` becomes a
bug fix entry. Keep the prefix when squashing a PR.

| Prefix | Release notes |
| --- | --- |
| `feat:` | Added |
| `fix:` | Fixed |
| `perf:` | Performance |
| `docs:` | Documentation |
| `security:` | Security |
| `feat(cli):` or `fix(cli):` | CLI |
| `refactor:` or `revert:` | Changed |
| `chore:`, `ci:`, `test:`, `build:`, `style:` | Omitted by default |

Mark a breaking change with `!` before the colon or a `BREAKING CHANGE:`
footer. Explain any required migration in the PR. Breaking changes take
priority over the normal category, including for maintenance commits.

Run `pnpm changelog:preview` after committing to see the draft. Leave
version selection and final editing to [release preparation](docs/GIT_WORKFLOW.md#releases).

## Submit a pull request

Commit your changes, then run the [required checks](docs/DEVELOPMENT.md#pull-request-checks)
and resolve failures before opening the pull request.

```bash
git fetch origin develop
scripts/pr-checklist.sh --base-ref origin/develop
```

Target `develop` from a branch named `feature/<short-description>`. Follow the
[Git workflow](docs/GIT_WORKFLOW.md) for the PR helper and hotfix process.
If contributing from a fork, push to your fork and open a pull request against
Threadmark’s `develop` branch. Complete the [PR template](.github/pull_request_template.md),
include test results, and link the issue with `Refs #123` or `Closes #123`
using the actual issue number.

Threadmark uses the [GNU AGPL v3.0 only](LICENSE). Read the
[Contributor License Agreement](CLA.md) before submitting a contribution.
If the CLA bot requests a signature, post the exact phrase it provides in
a comment on your pull request.
