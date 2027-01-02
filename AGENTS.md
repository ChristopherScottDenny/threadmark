# Threadmark — Agent & Developer Instructions

## Project Overview

**Threadmark** is a cross-platform, local-first Markdown writing studio built with **Tauri v2 (Rust + TypeScript)**.

- **Core features:** Offline ONNX Named Entity Recognition (NER) for Characters & Places, optional BYOK LLM enrichment, plain `.md` + YAML frontmatter Story Bible linking (`[[wikilinks]]`), embedded Git (`git2`), and `.docx`/`.epub`/Typst `.pdf` manuscript export.

## Repository Structure

- `crates/core/` — Pure Rust library (`ner`, `parser`, `cache`, `git`, `export`, `models`). Keep UI/Tauri dependencies out of this crate so `cargo test --workspace` runs fast headlessly.
- `crates/cli/` — Headless `threadmark` CLI binary for testing and vault automation.
- `src-tauri/` — *(Added in v0.2)* Tauri v2 desktop shell, OS `keyring` credential storage, and IPC `#[tauri::command]` wrappers.
- `src/` — *(Added in v0.2)* TypeScript + CodeMirror 6 writing studio and Story Bible UI.
- `docs/` — Architectural specs (`SCHEMA.md`, `ROADMAP.md`). Read these before modifying data formats.

## Build & Test Commands

- Run Rust tests: `cargo test --workspace`
- Run CLI: `cargo run -p threadmark-cli`
- Repository checks: `pnpm quality` (apply automatic fixes with `pnpm quality:fix`). See [development setup](docs/DEVELOPMENT.md#repository-quality-checks).
- Frontend checks: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`
- Desktop dev app *(v0.2+)*: `pnpm tauri dev`

## CLI support for features

When adding or changing a feature, check whether it would be useful from a terminal or in automation. If it operates on saved vault data and makes sense without the editor, add or update the corresponding `threadmark` CLI operations in the same change. Keep file formats, validation, and behavior consistent with the desktop app. Reuse shared logic in `crates/core` where practical. Follow existing CLI conventions for `--json` and `--dry-run`, add CLI tests, and update [the CLI guide](docs/CLI.md).

UI-only interactions such as zoom, pane layout, and keyboard shortcuts need no CLI equivalent.

## Git Workflow

Follow the branch types, naming, and pull request targets in [`docs/GIT_WORKFLOW.md`](docs/GIT_WORKFLOW.md). Keep issue work on a dedicated feature branch and do not commit feature work directly to `main` or `develop`.

- Before creating a feature branch, fetch the latest remote `develop` and create the branch from `origin/develop` (not a possibly stale local `develop`):

  ```bash
  git fetch origin develop
  git switch --create feature/<short-description> origin/develop
  ```

- Before opening a pull request, fetch the target branch and run `scripts/pr-checklist.sh --base-ref origin/develop` for feature work or `scripts/pr-checklist.sh --base-ref origin/main` for a hotfix. Resolve failures and install any required checklist tools before creating the PR; do not skip the script.

Releases ship by PR from `develop` into `main` (merge commit) followed by a `vX.Y.Z` tag on `main`; there are no `release/*` branches.

## Strict Coding & Data Rules

1. **Plain-Text Portability:** All manuscript chapters and Story Bible sheets must remain valid Markdown with standard YAML frontmatter. Never invent proprietary binary formats for user prose.
2. **Git & Cache Hygiene:** Never write high-frequency caches (`.threadmark/index.sqlite`) or API keys into Git-tracked files. BYOK keys must use the OS keychain via the `keyring` crate.
3. **Rust Error Handling:** Return structured `Result<T, ThreadmarkError>` types from `crates/core`; never `.unwrap()` on user files or external API responses.
4. **Type Safety:** Keep Rust IPC structs (`serde::Serialize`/`Deserialize`) strictly mirrored in TypeScript interfaces (`src/types/`).
