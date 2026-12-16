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
chapter with two inline scenes, a YAML `beats` list, and example
`writing_goals` of 3,000 words and 900 seconds of reading time:

```bash
threadmark init ./my-novel
threadmark init ./my-novel --with-example-chapter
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

The example option creates `Chapters/chapter-001.md` only if missing.
Each chapter holds its prose beneath optional YAML frontmatter. Press Enter
twice or use **Insert scene break** to start the next scene. Threadmark
writes a standalone `---` surrounded by blank lines. The explorer lists
scenes under the open chapter. Selecting a scene moves the caret without
saving or opening another file. Beats belong to the chapter and stay out of the
editor, word count, and prose diff.

```bash
cargo test --workspace
```

## Desktop UI

Run `pnpm install --frozen-lockfile` and `pnpm tauri dev` for the desktop app.
Use `pnpm dev` for a browser preview with a local draft.

React owns the application layout, explorer, command palette, dialogs and
status bar. Each mounted `EditorPane` hosts one Milkdown Crepe editor.
Keep document changes, selection and undo history inside Crepe. Use the
editor handle for saves and formatting commands. The Rust backend manages
vault access and YAML frontmatter.

The centered title shows the current document. Use the left and right
sidebar icons for the explorer and properties. Open **More actions** (…)
for file commands, Git review, and theme switching. Press **Cmd+Shift+P**
on Mac or **Ctrl+Shift+P** elsewhere to search the command palette.

The footer shows save status, live word count, chapter word goal when set,
and estimated reading time rounded up to whole minutes. Reading speed comes
from `writing_goals.wpm` in `book.yaml`, defaulting to 240 words per minute.
The header and footer fade as you type. Move the pointer to reveal them.

### Document properties

Open a chapter or Story Bible sheet and choose the right sidebar icon
or **Toggle document properties** in the command palette. Edit chapter details, writing
goals and beats in the right sidebar. List fields take one entry per line.
**Reset properties** drops pending metadata edits and keeps your prose edits.
Closing the sidebar retains changes. Save with Cmd+S or Ctrl+S, or switch files
to save both together. Editing properties may reformat YAML. Prose-only edits
keep the original frontmatter formatting.

### Save a revision

Choose **More actions → Save revision** or search for **commit** in the
command palette. On macOS, **File → Save Revision** opens the same dialog.
Threadmark saves pending file and property edits before showing the changes.
If the vault has no repository, **Start local history** initializes Git there.

Review the list of new, edited, and removed files, give the revision a name,
and optionally describe what changed. **Save revision** creates one local
Git commit on the current branch. The name becomes its subject and the
description becomes its message body. Threadmark uses your Git identity,
falling back to `Threadmark Writer <writer@threadmark.local>` if unavailable.

The desktop revision includes Markdown files directly under `Chapters/`,
`StoryBible/Characters/`, and `StoryBible/Places/`, plus `book.yaml`.
It excludes the local draft, cache, and unrelated files. No push occurs.
Finish staged or conflicting changes in Git before saving a revision.
Use **Refresh** if files changed while you were writing the description.

### Review a manuscript against Git

Open a vault file and choose **More actions → Review changes** or search for
**diff** in the command palette. Pick a Git revision to compare its body with the current editor,
including unsaved edits. The list follows first-parent history at the current
path and collapses consecutive identical file versions.

Red strikethrough shows the committed text and green shows the working text.
Use **Previous** and **Next** to inspect Milkdown changes. **Keep** leaves
the working text intact. **Revert** marks a change for restoration from Git.
Apply the selected reverts as one undoable edit, or press Escape to cancel.
Unmarked changes stay as written. The usual save behavior preserves the
current YAML header. Review never checks out, stages or commits files.

## Desktop packaging

With [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) installed,
run `pnpm install --frozen-lockfile` and `pnpm build:desktop`. The local
build uses the host platform and writes to `src-tauri/target/release/bundle/`.
The PR checklist compiles the optimized desktop binary. CI also builds and
checks these release artifacts.

| Platform | Release assets |
| --- | --- |
| macOS Apple Silicon and Intel | App bundle in a ZIP and DMG for each architecture |
| Windows x64 | MSI and NSIS setup EXE |
| Linux x64 | AppImage and DEB |

Run `pnpm version:check` to check the workspace and desktop versions.
See [release preparation and signing](docs/GIT_WORKFLOW.md#releases) for
version updates, optional credentials and tag publication.

## Pull request checks

Run the local CI checklist before opening or updating a pull request:

```bash
scripts/pr-checklist.sh
```

The script scans changes against `origin/develop` by default. Use
`--base-ref origin/main` for hotfix pull requests. It requires `cargo-llvm-cov`,
`cargo-deny`, `gitleaks`, Node.js, pnpm, and the native Tauri build dependencies.
The checklist installs Playwright Chromium unless you set `PW_CHANNEL=chrome`
to use an installed Chrome browser.

CI and the local checklist require **85% line coverage independently** for
each component. To run a single coverage check, use the commands below.
For UI coverage, first run `pnpm install --frozen-lockfile` and
`pnpm exec playwright install chromium`.

| Component | Command | HTML report under `target/pr-checklist/` |
| --- | --- | --- |
| Rust core and CLI | `cargo llvm-cov --workspace --locked --html --output-dir target/pr-checklist/coverage-report --fail-under-lines 85` | `coverage-report/html/index.html` |
| Desktop | `scripts/desktop-coverage.sh` | `desktop-coverage/html/index.html` |
| TypeScript UI | `pnpm coverage:ui` | `ui-coverage/html/index.html` |

The desktop job runs on macOS so the native menu is included. UI coverage
uses Istanbul with Playwright. The normal dev server and production bundle
do not include instrumentation.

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

## Chapter analysis on desktop

Open a chapter and select **Entities** in the right sidebar, then **Analyze
chapter**. Alternatively, search for **Analyze chapter** in the command
palette. This manual scan uses the current editor prose, including unsaved
changes, without sending YAML or Markdown formatting to the extractor.
Results group known names and aliases from the Story Bible and list new
discoveries with mention counts. Editing marks the previous results as
outdated. Analysis does not change files, create links or run as you type.

The dictionary is always available. Choose **More actions → Entity model
settings → Download GLiNER** to add local inference. This downloads the
[quantized GLiNER Small v2.1 model and tokenizer](https://huggingface.co/onnx-community/gliner_small-v2.1/tree/8142fb00740ccea973e64b1272949ff48653df5e)
(about 192 MB) into the application's local data folder under `models/`.
Both files are verified against pinned SHA-256 hashes. No manuscript data is
sent. Run **Analyze chapter** again after installation. If the model fails,
the dictionary remains available and settings offer reinstallation.

Desktop builds enable the core `gline-ner` feature. Use `pnpm build:desktop`
for release packaging. The build and development scripts use curl to cache
Microsoft's pinned ONNX Runtime 1.20.1 NuGet package under the ignored
`src-tauri/runtime/` directory. The installer includes the target's native
library and notices. Model weights are downloaded separately by the user.
The CLI uses its own settings and model paths.

## Experimental CLI NER

Build the CLI with the optional `gline-ner` feature to run local GLiNER inference. The
default build does not compile the inference dependencies. The CLI does not
bundle or automatically download model assets.

Download the tokenizer and quantized GLiNER small v2.1 ONNX model into the
ignored `models/` directory:

```bash
mkdir -p models/gliner_small-v2.1/onnx
curl -fL \
  https://huggingface.co/onnx-community/gliner_small-v2.1/resolve/main/tokenizer.json \
  -o models/gliner_small-v2.1/tokenizer.json
curl -fL \
  https://huggingface.co/onnx-community/gliner_small-v2.1/resolve/main/onnx/model_int8.onnx \
  -o models/gliner_small-v2.1/onnx/model.onnx
```

The ONNX file is about 183 MB. The upstream v2.1 model card lists Apache-2.0;
check the model card and terms before redistributing model files. See the
[ONNX model files](https://huggingface.co/onnx-community/gliner_small-v2.1/tree/main/onnx)
and [upstream model card](https://huggingface.co/urchade/gliner_small-v2.1).

This feature dynamically loads ONNX Runtime. Download the CPU shared library
for your OS and architecture from the
[ONNX Runtime v1.20.0 release](https://github.com/microsoft/onnxruntime/releases/tag/v1.20.0),
then set `ORT_DYLIB_PATH` to its full path. For example:

```bash
# Linux
export ORT_DYLIB_PATH="/path/to/onnxruntime/lib/libonnxruntime.so"

# macOS
export ORT_DYLIB_PATH="/path/to/onnxruntime/lib/libonnxruntime.dylib"
```

On Windows PowerShell, set it to the extracted DLL:

```powershell
$env:ORT_DYLIB_PATH = "C:\path\to\onnxruntime.dll"
```

Configure the backend in the user settings file. Its default location is
`~/Library/Application Support/Threadmark/settings.toml` on macOS,
`%APPDATA%\\Threadmark\\settings.toml` on Windows, and
`$XDG_CONFIG_HOME/Threadmark/settings.toml` (or `~/.config/Threadmark/settings.toml`)
on Linux. `THREADMARK_SETTINGS` overrides the path. For GLiNER, create:

```bash
mkdir -p "$HOME/Library/Application Support/Threadmark"
cat > "$HOME/Library/Application Support/Threadmark/settings.toml" <<'EOF'
[entity_extraction]
backend = "gliner"
model_path = "/absolute/path/to/threadmark/models/gliner_small-v2.1/onnx/model.onnx"
tokenizer_path = "/absolute/path/to/threadmark/models/gliner_small-v2.1/tokenizer.json"
labels = ["person", "place"]
minimum_confidence = 0.5
# Optional; ORT_DYLIB_PATH in the environment takes precedence.
ort_library_path = "/absolute/path/to/libonnxruntime.dylib"
EOF
```

Then run extraction with plain text output or JSON:

```bash
cargo run -p threadmark-cli --features gline-ner -- ner ./examples/ner-story.md
cargo run -p threadmark-cli --features gline-ner -- ner ./examples/ner-story.md --json
```

The command prints only the extracted entity type, mention, UTF-8 byte range,
and (for GLiNER) confidence. It processes the Markdown body, leaving YAML
frontmatter out of extraction and unchanged in the source. The default
`dictionary` backend needs no model or feature flag; it reports capitalized
multiword candidates. Set `backend = "dictionary"` to use it explicitly.

### Chapter extraction and performance tests

GLiNER processes overlapping windows of up to 320 splitter tokens, including
punctuation. Each prompt fits a 512-piece budget including labels and special
tokens. The planner prefers paragraph breaks, then sentence endings, after
160 tokens. Windows share up to 64 tokens, reduced for small budgets.
If a single word cannot fit with the labels, extraction returns an error.

Mentions use UTF-8 byte offsets into the Markdown body. When predictions
overlap, the highest confidence wins, with longer spans winning ties.
Repeated mentions at different positions are retained. The configured
`minimum_confidence` applies during GLiNER decoding.

Run the timing tests separately in release mode on an idle machine.

```bash
cargo test --release --locked -p threadmark-core --lib chapter_planning_performance -- --ignored --nocapture
cargo test --release --locked -p threadmark-core --features gline-ner --lib chapter_inference_performance -- --ignored --nocapture
```

The first test measures window planning on pre-tokenized synthetic input
over 100 iterations. The second needs the local model, tokenizer and runtime
described above. It checks detections near both ends of synthetic chapters
and reports median wall time over three warm runs, including tokenization
and merging. It uses person and location labels at 0.35 confidence without
writing settings. Timings exclude model loading and are diagnostic only.
