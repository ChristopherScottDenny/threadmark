---
title: Threadmark command line
description: Install and use the Threadmark CLI to manage vaults, goals, search, proofing, export, local history and entity extraction.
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

To explore a complete book offline, initialize a new or empty folder with
the bundled example *The Dead Man’s Key*.

```bash
threadmark init janus --with-example --dry-run --json
threadmark init janus --with-example
```

The example includes three acts, five chapters, five plot threads, Story Bible
sheets and book metadata. From inside `janus`, run `threadmark move` without
arguments to see the hierarchy and `threadmark plot list` to trace the beats
across threads. Open the folder in the desktop app to give it a fresh
vault identity. Choose either `--with-example` or `--with-example-chapter`.

For an existing manuscript, copy the chapters, Story Bible, plot threads,
`book.yaml` and optional `Acts.md` into the destination first. Run `threadmark init` with that folder
as the path. Leave out `.threadmark/` so a new copy gets its own identity
when opened in the desktop app.

Add `--with-example-chapter` to create `Chapters/chapter-001.md` if missing.
See the [writer’s guide](https://christopherscottdenny.github.io/threadmark/writing/)
for a walkthrough.

## Automate a saved manuscript

Run these commands against a vault directory or omit the vault from inside it.
Threadmark looks upward for the nearest directory containing both `Chapters/`
and `StoryBible/`. Save open desktop edits first. These commands run offline.

```bash
threadmark outline my-novel --scenes --json
threadmark search my-novel 'pov:"Eleanor" AND "the gate"'
threadmark validate my-novel --json
threadmark lint my-novel --dialect UK
threadmark export my-novel --format docx --output submission.docx
```

### Outline and search

`outline` lists direct Markdown children of `Chapters/` by position, breaking
ties in natural filename order. It includes word counts and uses chapter
titles when present. Add `--scenes` for one-based scene numbers and names.
JSON includes stable chapter and scene IDs when present. An implicit first
scene has number 1 even when it has no ID.

`search [VAULT] QUERY` accepts the desktop search language. Quote the entire
expression as one argument. Narrow results with `--scope Chapters/` or
`--scope StoryBible/`. Use `--case-sensitive`, `--whole-word` or `--fuzzy`
to control matching. Search refreshes the disposable SQLite cache from
saved Markdown and can add the cache exclusion to `.gitignore`. A file
matching only metadata may have no matching passages.

### Organize a manuscript

Run `threadmark move` for the current outline. Use `--vault PATH` from outside
the vault. Addresses are one-based chapter, chapter.scene or chapter.scene.beat
numbers. Acts use `a1`, `a2`, etc. The unassigned group is `a0`. Read the
outline again after each move because the numbers follow reading order.
Each chapter in the JSON outline includes its vault-relative `path` so scripts
can match a file to its current address.

```bash
threadmark move --json
threadmark move 2 1 --dry-run
threadmark move 1.2 2.1 --after
threadmark move 1.1.2 2.1 --dry-run --json
threadmark move --new-act "Departure" --description "Leaving home"
threadmark move 1 a1
```

Drop before a sibling by default, use `--after` to follow it, or specify a
parent to append. A scene carries its beats. A beat carries prose and inline
notes until the next beat or scene. Chapter moves update positions and keep
filenames. Acts are optional. Unassigned chapters come first. Changes report
`changed` paths and `dry_run` in JSON. Save a revision before scripted edits.
The former `plot move`, `--point` and beat `--end` options have been retired.

### Plot threads and beats

Run `threadmark plot` inside a vault to list threads, milestones and beats
in manuscript order. Use `--vault PATH` from elsewhere. Save open edits
before making changes and use **Reload** in the desktop timeline afterward.

```bash
threadmark plot list --json
threadmark plot new-thread "Missing prince" --color '#527acf'
threadmark plot new-beat chapter-001.md "The letter" --thread THREAD_ID --milestone introduction
threadmark plot edit-beat BEAT_ID --details "Elena recognizes the seal." --status written
threadmark plot link OTHER_THREAD_ID BEAT_ID --milestone climax
threadmark plot edit-thread THREAD_ID --title "The investigation"
threadmark plot unlink OTHER_THREAD_ID BEAT_ID
```

Replace the placeholders with IDs from the list or creation results. For an
older beat without an ID, use its listed `Chapters/file.md:line` reference.
Editing or linking assigns a UUID. Run the list again after edits
because line numbers can change.

- `new-beat` appends a comment to the chapter. The `--thread` flag
  is optional. Milestones are `introduction`, `development`, `turning-point`,
  `climax` and `resolution`. Using `link` without a milestone clears the
  existing classification while keeping the link.
- `remove-thread THREAD_ID` deletes the thread file, including planning notes.
  `remove-beat BEAT_ID` removes the comment and all memberships.
  Preview changes with `--dry-run` and use a Git snapshot for recovery.
- Add `--json` for scripts. List results contain `threads`, `beats` and
  `errors`. Each beat includes the one-based `scene` containing its start.
  Changes report `id`, `files` and `dry_run`. A preview ID is
  temporary. No files are written during a preview. Edits can reformat YAML
  in changed fields. The CLI reads saved Markdown without rebuilding SQLite.

### Chapter Health

```bash
threadmark health my-novel
threadmark health my-novel --chapter chapter-001.md --json
```

Review saved chapter fields without updating files or rebuilding the index.
The chapter argument accepts a filename or a path such as `Chapters/chapter-001.md`.
Incomplete checks are advisory and exit successfully. Disabled health or an
empty selection returns an empty chapter list without a score.

The CLI reads the application settings and then the vault overrides described in
[Settings files](SCHEMA.md#settings-files). To isolate the application configuration,
set `THREADMARK_SETTINGS` to a file such as `/tmp/revision.toml`. The defaults are

```toml
[chapter_health]
enabled = true
checks = ["title", "status", "summary", "character_links"]
```

The CLI can read legacy `settings.health.json` without migrating it.
For `lint`, an explicit `--dialect` takes precedence over `proofreading.language`.
Invoking lint with automatic proofreading off uses US English.

Other check names are `position`, `pov`, `location`, `characters`, `places`,
`tags` and `writing_goals`. Each selected check counts once per chapter.

### Validation and proofing

`validate` checks book, chapter and Story Bible metadata, duplicate document
and scene IDs and conflicting entity corrections. It also reports duplicate plot IDs,
missing beat references and duplicate beat IDs. A wikilink can introduce a new entity
before its sheet exists. This is valid. Validation runs without writing the
cache or changing source files.

`lint` checks visible chapter text with Harper. Choose `US` (default), `UK`,
`CA`, `AU` or `IN` with `--dialect`. The spelling vocabulary includes entity
names, aliases and `.threadmark/dictionary.txt`. Findings are suggestions.
The command never applies them. Run `validate` first if a file cannot be parsed.

### Export

```bash
threadmark export my-novel -o submission.docx --title-page --scene-separator "#"
threadmark export my-novel -o sample.docx --preset reading-copy --chapter Chapters/chapter-001.md
threadmark export my-novel -o novel.epub
threadmark export my-novel -o novel.pdf --dry-run --json
```

The output extension determines the format. An explicit `--format` must
match it. Repeat `--chapter` with vault-relative paths to export a selection
in manuscript order. DOCX accepts `standard-manuscript` (default) and
`reading-copy` presets. The PDF layout supports prose, headings, quotes
and scene breaks. Unsupported content can cause an export error.

The destination directory must exist. Use `--force` to replace an existing
regular output file. Threadmark renders in memory before writing a temporary
file beside the destination. A render failure leaves the destination intact.
`--dry-run` renders and reports the byte count without creating a file.

### Scripting contract

Use `--json` for machine-readable results on stdout. Diagnostics go to stderr.
Check the exit code before parsing. A findings report is still available on
exit 3. Offsets are half-open UTF-16 ranges in the returned text. Paragraph
ordinals are zero-based in JSON and one-based in terminal output.

| Command | JSON fields |
| --- | --- |
| `health` | `enabled`, selected `checks[]` and `chapters[]` with `path`, `completed`, `total` and `checks[]` containing a `field` and `findings[]` with `field` and `message` |
| `outline` | `words`, `chapters[]` with `path`, nullable `id`, `title`, nullable `position`, `words` and optional `scenes[]` with `number`, nullable `id`, `title` |
| `search` | `files[]` with `path` and `passages[]` containing `ordinal`, `text`, `ranges` and `approximate` range indices, plus top-level `skipped[]` |
| `validate`, `index rebuild` | Counts for `documents`, `entities`, `links`, plus `document_errors[]` and `conflicts[]` |
| `lint` | `findings[]` with `path`, `paragraph`, `text`, `start`, `end`, `category`, `rule`, `message`, `replacements` |
| `export` | `output`, `format`, `bytes`, `chapters` count and `dry_run` |
| `init`, `logs` | `path`, plus `dry_run`, `with_example` and `with_example_chapter` for initialization |
| `goal set`, `goal clear` | `vault`, nullable `chapter` and `dry_run` |
| `history status`, `history diff` | `files[]` with `path` and `kind`, or `diffs[]` with `path`, `added_words` and `deleted_words` |
| `history snapshot` | `dry_run` with a preview of `files[]` or the resulting `commit` |

| Exit | Meaning |
| --- | --- |
| 0 | Success, including an empty search |
| 1 | Operation failed, such as a read, parse or render error |
| 2 | Invalid usage or search syntax |
| 3 | Validation or lint findings, skipped search files or index problems |

Use `--dry-run` with `init`, `goal set`, `goal clear`, `index rebuild`,
`history snapshot` or `export`. A snapshot preview requires an existing Git
repository. Previews do not check every filesystem permission.

### Shell completions

Generate a script for Bash, Zsh, Fish or PowerShell. For example, in Bash run
`source <(threadmark completions bash)`. Other shell names are `zsh`, `fish`
and `powershell`.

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
repository if needed. Omitting `--vault` uses the enclosing vault or, outside a vault, the current directory.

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
