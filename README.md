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

## Experimental NER

Build with the optional `gline-ner` feature to run local GLiNER inference. The
default build does not compile the inference dependencies. Threadmark does not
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
