---
title: Threadmark command line
description: Install and use the Threadmark CLI to manage vaults, goals, local history, indexing, and entity extraction.
---

## Installation

<a class="download-button" href="https://github.com/ChristopherScottDenny/threadmark/releases">Download the CLI on GitHub</a>

Under **Assets**, choose the archive starting with `threadmark-` and ending
with the text for your platform.

| Platform | Archive filename ending |
| --- | --- |
| macOS (Apple silicon) | `aarch64-apple-darwin.tar.gz` |
| macOS (Intel) | `x86_64-apple-darwin.tar.gz` |
| Windows (x64) | `x86_64-pc-windows-msvc.zip` |
| Linux (x64) | `x86_64-unknown-linux-gnu.tar.gz` |

Extract the archive and put `threadmark` (or `threadmark.exe` on Windows)
in a directory on your `PATH`. Run `threadmark --help` to check the installation.

If no release is available, you can install from a source checkout with
Rust and Cargo. Run this from the repository root.

```bash
cargo install --path crates/cli --locked
```

## Initialize a vault

```bash
threadmark init my-novel
```

Creates `Chapters/`, `StoryBible/Characters/`, `StoryBible/Places/`, `StoryBible/Items/`, `.threadmark/` and a `.gitignore` entry for the cache. Re-running is safe and preserves existing files.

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

## Set writing goals

The examples below use the sample vault created with
`threadmark init my-novel --with-example-chapter`. Save any open edits in
the desktop app before changing files from the terminal.

```bash
threadmark goal set my-novel --words 80000 --wpm 250
threadmark goal set my-novel --chapter chapter-001.md --words 3000 --minutes 15
threadmark goal show my-novel --chapter chapter-001.md --json
threadmark goal clear my-novel --chapter chapter-001.md --time
```

Chapter paths are relative to `Chapters/`. Omit `--chapter` for manuscript
goals in `book.yaml`. Reading speed applies to the whole vault and defaults
to 240 words per minute. Use `--seconds` for a more precise time target.
The last example removes only the chapter’s time target. With no field
flags, `clear` removes all goals at the selected level, including the speed
override when clearing the whole vault.

## Rebuild the local index

```bash
threadmark index rebuild my-novel
threadmark index status my-novel --json
```

Rebuilding reads saved Markdown and replaces the cache in
`.threadmark/index.sqlite`. If the command exits with code 3, it wrote
the index but found problems. Review the reported files or conflicting
corrections, fix the Markdown, and rebuild. Both commands accept `--json`.

## Review and save local history

Check the vault path first. Even `status` and `diff` initialize a Git
repository if needed. Omitting `--vault` uses the current directory.

```bash
threadmark history status --vault my-novel
threadmark history diff --vault my-novel
```

**Review the file list before taking a snapshot.** The CLI stages changes
across the vault, including non-manuscript files Git tracks or does not
ignore. It includes the vault dictionary and excludes the index cache.
The desktop **Save revision** dialog has a narrower file list.
The CLI diff reports words added and removed in Markdown files. For a
comparison of individual edits, use **Review changes** in the desktop app.

With your Git name and email configured, supply a message to create a
local commit. This does not push to a remote.

```bash
threadmark history snapshot --vault my-novel -m "Revise the opening scene"
```

## Extract names and places

```bash
threadmark ner my-novel/Chapters/chapter-001.md --json
```

This reads the saved Markdown body and uses the backend selected in your
user settings. Omit `--json` for human-readable output. The CLI dictionary
scan runs on one file without loading the vault’s Story Bible. For matches
against saved names and aliases, use **Analyze chapter** in the desktop app.

If your settings select GLiNER, install a build with model support using
`cargo install --path crates/cli --locked --features gline-ner` and follow
the [local model setup guide](https://github.com/ChristopherScottDenny/threadmark/blob/develop/docs/DEVELOPMENT.md#experimental-cli-ner).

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

## Generate a reading copy from chapter files

From a source checkout, run the Rust example with the desired output format enabled.

```sh
cargo run -p threadmark-core --features epub --example reading_copy -- Novel.epub Chapters/*.md
cargo run -p threadmark-core --features pdf --example reading_copy -- Novel.pdf Chapters/*.md
```

The example uses the output filename stem as the title, reads saved chapters only,
and refuses to replace an existing file. EPUB preserves link labels and omits their
destinations. Embedded images are unsupported. Review the output before sharing.
