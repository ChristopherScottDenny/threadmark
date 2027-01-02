#!/usr/bin/env bash
# pnpm provides the project-local tools on PATH. CI splits the native Rust
# work across Linux and macOS and runs the portable checks on Linux.
set -euo pipefail
cd "$(dirname "$0")/.."

shell_files=(scripts/*.sh tests/branch-policy/*.sh .github/scripts/*.sh .github/scripts/macos/hdiutil)
python_files=(scripts/*.py tests/*.py crates/core/tests/*.py)
toml_files=(*.toml crates/*/Cargo.toml src-tauri/Cargo.toml)
yaml_files=(.yamllint.yml .github/**/*.yml .github/*.yml pnpm-workspace.yaml)
markdown_files=('*.md' '!THIRD_PARTY_NOTICES.md' 'docs/**/*.md' '.github/**/*.md')

check_files() {
  pnpm format:check
  pnpm lint
  pnpm typecheck
  stylelint 'src/**/*.css' 'website/src/**/*.css'
  markdownlint-cli2 "${markdown_files[@]}"
  node scripts/check-json.mjs
  taplo fmt --check "${toml_files[@]}"
  taplo lint "${toml_files[@]}"
  ruff format --check "${python_files[@]}"
  ruff check "${python_files[@]}"
  shfmt -d -i 2 -ci "${shell_files[@]}"
  shellcheck "${shell_files[@]}"
  yamllint --strict "${yaml_files[@]}"
  actionlint
}

check_desktop() {
  cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
  cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings -D missing_docs
}

case "${1:-check}" in
  portable) check_files ;;
  desktop) check_desktop ;;
  check)
    check_files
    cargo fmt --all -- --check
    cargo clippy --workspace --all-targets --locked -- -D warnings -D missing_docs
    check_desktop
    ;;
  fix)
    cargo fmt --all
    cargo fmt --manifest-path src-tauri/Cargo.toml --all
    taplo fmt "${toml_files[@]}"
    ruff check --fix "${python_files[@]}"
    ruff format "${python_files[@]}"
    shfmt -w -i 2 -ci "${shell_files[@]}"
    markdownlint-cli2 --fix "${markdown_files[@]}"
    stylelint --fix 'src/**/*.css' 'website/src/**/*.css'
    pnpm lint:fix
    pnpm format
    ;;
  *)
    echo "Usage: $0 [check|portable|desktop|fix]" >&2; exit 2
    ;;
esac
