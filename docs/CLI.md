---
title: Threadmark command line
description: Install and use the Threadmark CLI to initialize a vault and inspect Markdown documents.
---

## Installation

Check [GitHub Releases](https://github.com/ChristopherScottDenny/threadmark/releases)
for a CLI binary for your platform. To install from a source checkout with
Rust and Cargo, run this from the repository root.

```bash
cargo install --path crates/cli --locked
```

## Initialize a vault

```bash
threadmark init my-novel
```

Creates `Chapters/`, `StoryBible/Characters/`, `StoryBible/Places/`, `.threadmark/` and a `.gitignore` entry for the cache. Re-running is safe and preserves existing files.

Add `--with-example-chapter` to create `Chapters/chapter-001.md` if missing.
See the [writer’s guide](https://christopherscottdenny.github.io/threadmark/writing/)
for a walkthrough.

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
described in the
[vault schema](https://christopherscottdenny.github.io/threadmark/schema/).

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

For local model setup and extraction tests, see the
[developer guide](https://github.com/ChristopherScottDenny/threadmark/blob/develop/docs/DEVELOPMENT.md#experimental-cli-ner).
