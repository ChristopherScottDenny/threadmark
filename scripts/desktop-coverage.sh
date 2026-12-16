#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../src-tauri"
# Only unit-test modules are outside cargo-llvm-cov's default tests/ exclusion.
cargo llvm-cov --locked --ignore-filename-regex 'src/(.*/)?tests\.rs$' --summary-only
cargo llvm-cov report --ignore-filename-regex 'src/(.*/)?tests\.rs$' --html \
    --output-dir ../target/pr-checklist/desktop-coverage --fail-under-lines 85
