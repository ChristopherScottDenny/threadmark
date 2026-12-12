# Threadmark

> Local-first Markdown writing studio with offline Named Entity Recognition (NER) for automatic character & place linking, optional BYOK AI, and built-in Git version control.

## Why Threadmark?
- **100% Plain-Text Portability:** Your chapters and Story Bible live as standard `.md` files with YAML frontmatter—readable in Obsidian, VS Code, or any editor forever.
- **Offline Entity Detection:** Automatically spots characters and places as you draft, resolving nicknames via YAML `aliases` and building a linked Story Bible without sending unpublished manuscripts to the cloud.
- **Writer-Friendly Git:** Invisible draft snapshots, word-count prose diffs, and one-click "Alternate Scene" branches powered by embedded `libgit2`.
- **Optional BYOK AI:** Connect OpenAI, Anthropic, OpenRouter, or local Ollama models using your own key (stored in your OS Keychain) for deep coreference resolution and character sheet summaries.

## Development Status
Currently in **v0.1 (Rust Core Engine)**. See [`docs/ROADMAP.md`](docs/ROADMAP.md) and [`AGENTS.md`](AGENTS.md) for architecture details.

Initialize a project with the standard folder layout, or include a sample
chapter and a scene with populated beat metadata:

```bash
threadmark init ./my-novel
threadmark init ./my-novel --with-example-scene
```

## Install the CLI

Once a version is published to crates.io, install it with Rust's Cargo:

```bash
cargo install threadmark-cli
```

Release builds for macOS, Windows, and Linux are attached to each version tag
on the [GitHub Releases page](https://github.com/ChristopherScottDenny/threadmark/releases).
For a new version, publish `threadmark-core` first and then `threadmark-cli`
with `cargo publish -p threadmark-core` and `cargo publish -p threadmark-cli`.

The example option creates `Chapters/chapter-001.md` and
`Scenes/scene-001.md` when those files do not already exist.

```bash
cargo test --workspace
```

## Pull request checks

Run the local CI checklist before opening or updating a pull request:

```bash
scripts/pr-checklist.sh
```

The script scans changes against `origin/develop` by default. Use
`--base-ref origin/main` for hotfix pull requests. It requires `cargo-llvm-cov`,
`cargo-deny`, and `gitleaks`; frontend checks run automatically when a
`package.json` is present.

## Initialize a vault

```bash
threadmark init my-novel
```

Creates `Chapters/`, `StoryBible/Characters/`, `StoryBible/Places/`, `.threadmark/` and a `.gitignore` entry for the cache. Re-running is safe and preserves existing files.

## Document statistics

Inspect a single UTF-8 Markdown file or pipe a document to standard input:

```bash
threadmark stats chapter.md
threadmark stats --json chapter.md
cat chapter.md | threadmark stats --json
threadmark stats - < chapter.md
```

Omit the file argument only when stdin is redirected or piped. The JSON object
contains numeric `words`, `wikilinks`, and `unique_wikilinks` fields and a
boolean `has_frontmatter` field. Wikilink totals include duplicates; unique
targets are compared exactly and case-sensitively. Word and link rules are
described in [`docs/SCHEMA.md`](docs/SCHEMA.md).

Statistics and help are printed to stdout; errors go to stderr. Exit codes are
0 for success, 1 for I/O or parse errors, and 2 for invalid usage. This command
does not modify the input or create a vault or cache.

## Logs

The CLI writes structured JSON logs to the operating system's per-user log
directory; `threadmark logs` prints the exact path. It keeps the seven most
recent daily log files. Set `RUST_LOG=debug`
(or another tracing filter) to increase detail. If the application data log
directory is unavailable, Threadmark uses a `threadmark/logs` directory under
the system temporary directory.
Logs include operation names, vault and document paths, and error context; they
do not include manuscript text or Git snapshot messages. If neither location
can be opened, diagnostics fall back to stderr. Search the JSON files with tools
such as `rg`.
