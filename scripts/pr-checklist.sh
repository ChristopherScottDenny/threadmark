#!/usr/bin/env bash
# Run the local checks used by Threadmark's pull request CI.
#
# Usage: scripts/pr-checklist.sh [--base-ref <git-ref>]
# The base ref defaults to origin/develop. For PRs targeting main, pass
# --base-ref origin/main. Required tools: cargo, cargo-llvm-cov, cargo-deny,
# gitleaks, and ripgrep. If package.json exists, pnpm and Node.js are required.
# To validate PR branch/body policy too, set PR_BODY and PR_BASE_BRANCH.

set -euo pipefail

usage() {
    cat <<'EOF'
Usage: scripts/pr-checklist.sh [--base-ref <git-ref>]

Runs formatting, lint, docs, tests, coverage, dependency audit, repository
hygiene, secret scanning, package checks, and frontend checks when applicable.

The default secret-scan base is origin/develop. Use --base-ref origin/main for
pull requests targeting main. Fetch the base branch before running the script.
Set PR_BODY and PR_BASE_BRANCH to also run the PR branch/body policy check.
EOF
}

base_ref="origin/develop"
while (($# > 0)); do
    case "$1" in
        --base-ref)
            if (($# < 2)); then
                printf 'error: --base-ref requires a Git ref\n' >&2
                exit 2
            fi
            base_ref="$2"
            shift 2
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            printf 'error: unknown option: %s\n' "$1" >&2
            usage >&2
            exit 2
            ;;
    esac
done

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"
cd "$repo_root"

require_command() {
    if ! command -v "$1" >/dev/null 2>&1; then
        printf 'error: required command not found: %s\n' "$1" >&2
        exit 1
    fi
}

run_check() {
    local name="$1"
    shift
    printf '\n==> %s\n' "$name"
    "$@"
}

require_command cargo
require_command git
require_command rg
require_command gitleaks
cargo llvm-cov --version >/dev/null 2>&1 || {
    printf 'error: install cargo-llvm-cov to run the coverage check\n' >&2
    exit 1
}
cargo deny --version >/dev/null 2>&1 || {
    printf 'error: install cargo-deny to run the dependency audit\n' >&2
    exit 1
}

if ! git rev-parse --verify "${base_ref}^{commit}" >/dev/null 2>&1; then
    printf 'error: base ref %s is unavailable; fetch it before running this script\n' "$base_ref" >&2
    exit 1
fi
merge_base="$(git merge-base "$base_ref" HEAD)"

require_command node
run_check 'CLI and desktop version parity' node scripts/release-version.mjs
run_check 'Rust formatting' cargo fmt --all -- --check
run_check 'Rust lint' cargo clippy --workspace --all-targets --locked -- -D warnings -D missing_docs
run_check 'Rust documentation' env RUSTDOCFLAGS=-D\ warnings cargo doc --workspace --no-deps --locked
run_check 'Rust doctests' cargo test --doc --workspace --locked
run_check 'Rust unit and integration tests' cargo test --workspace --locked
run_check 'Coverage (85% minimum)' cargo llvm-cov --workspace --html --output-dir target/pr-checklist/coverage-report --fail-under-lines 85 --locked
run_check 'Dependency audit' cargo deny --locked check

printf '\n==> Tracked cache, environment, and build files\n'
forbidden_files="$(git ls-files | rg '(^|/)(\.threadmark|node_modules|dist)/|\.sqlite$|(^|/)\.env($|\.)' || true)"
if [[ -n "$forbidden_files" ]]; then
    printf 'error: forbidden tracked files found:\n%s\n' "$forbidden_files" >&2
    exit 1
fi

printf '\n==> Core dependency boundaries\n'
core_deps="$(cargo tree -p threadmark-core --locked --prefix none --edges normal,build)"
if printf '%s\n' "$core_deps" | rg -q '^(tauri|keyring)([-_a-z0-9]*)? '; then
    printf 'error: threadmark-core must not depend on tauri or keyring\n' >&2
    exit 1
fi

run_check 'Branch-policy script self-tests' bash tests/branch-policy/test.sh
if [[ -n "${PR_BODY:-}" && -n "${PR_BASE_BRANCH:-}" ]]; then
    head_branch="${PR_HEAD_BRANCH:-$(git branch --show-current)}"
    run_check 'PR branch and issue-reference policy' env \
        HEAD_REF="$head_branch" \
        BASE_REF="$PR_BASE_BRANCH" \
        HEAD_REPO="${PR_HEAD_REPO:-}" \
        BASE_REPO="${PR_BASE_REPO:-}" \
        PR_BODY="$PR_BODY" \
        bash .github/scripts/branch-policy.sh
else
    printf '\n==> PR branch/body policy skipped (set PR_BODY and PR_BASE_BRANCH)\n'
fi
run_check 'Secret scan' gitleaks git --redact --verbose --log-opts="${merge_base}..HEAD" .
run_check 'Core package contents' cargo package --allow-dirty --list -p threadmark-core
run_check 'CLI package contents' cargo package --allow-dirty --list -p threadmark-cli

run_check 'Tauri desktop tests and coverage (85% minimum)' scripts/desktop-coverage.sh

if [[ -f package.json ]]; then
    require_command pnpm
    run_check 'Install frontend dependencies' pnpm install --frozen-lockfile
    run_check 'Frontend formatting' pnpm format:check
    run_check 'Frontend lint' pnpm lint
    run_check 'Frontend type check' pnpm typecheck
    # The no-bundle build skips the installer notice generator.
    run_check 'Desktop license notices' node scripts/notices.mjs desktop "$(rustc -vV | sed -n 's/^host: //p')" target/pr-checklist/desktop-notices
    # Tauri runs pnpm build through beforeBuildCommand.
    run_check 'Frontend and desktop release build' env CI=true pnpm build:desktop --no-bundle
    # PW_CHANNEL=chrome uses an existing Chrome installation.
    if [[ -z "${PW_CHANNEL:-}" ]]; then
        run_check 'Install Playwright Chromium' pnpm exec playwright install chromium
    fi
    run_check 'Browser UI tests and coverage (85% minimum)' pnpm coverage:ui
else
    printf '\n==> Frontend checks skipped (no package.json)\n'
fi

printf '\nPull request checklist passed.\n'
