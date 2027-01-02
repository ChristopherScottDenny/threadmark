# Developing Threadmark

## Run locally

Install Rust with Cargo, Node.js, pnpm, curl, and the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.
Run these commands from the repository root on `develop`.

```bash
pnpm install --frozen-lockfile
pnpm tauri dev
```

For a browser preview with a local draft, use `pnpm dev`. Vault access
requires the desktop app. To try the [writer’s guide](WRITING.md) without
installing the CLI, create a sample vault from the repository root.

```bash
cargo run -p threadmark-cli -- init ./my-novel --with-example-chapter
```

## Architecture

The Rust workspace contains the headless library in `crates/core/` and the
[CLI](CLI.md) in `crates/cli/`. The Tauri shell lives in `src-tauri/`.
Keep desktop dependencies out of the core library. Mirror Rust IPC types
in `src/types/` and review the [vault schema](SCHEMA.md) before changing
file formats.

React owns the application layout, explorer, command palette, dialogs and
status bar. Each mounted `EditorPane` hosts one Milkdown Crepe editor.
Keep document changes, selection and undo history inside Crepe. Use the
editor handle for saves and formatting commands. The Rust backend manages
vault access and YAML frontmatter.

### Format changes before 1.0

Test the current format and update fixtures and examples when it changes.
Before 1.0, avoid tests whose only purpose is reading a superseded format.
Starting with 1.0, review changes against released formats and add
compatibility or migration tests when changing persisted data.

### Manuscript consistency checks

When adding a shortcut or menu item, follow the same save and refresh path as
the existing action. Test the saved Markdown and the state after reopening.

| Action | Shared behavior | Regression coverage |
| --- | --- | --- |
| Create a chapter from the menu, palette, editor or Explorer | Flush pending edits before computing positions. Use `createChapter` and `manage_manuscript`. Reserve filenames and positions for chapters in Trash. | `tests/ui/explorer.spec.ts`, `src-tauri/src/manuscript.rs` |
| Rename a chapter or edit scene details | Use `saveDocument` and keep the returned body as the baseline for subsequent edits. Check the title in Properties and Explorer, and check linked characters and places in YAML. | `tests/ui/explorer.spec.ts`, `tests/ui/manuscript.spec.ts`, `src-tauri/src/tests.rs` |
| Trash or restore a chapter or scene | Use `manage_manuscript`. Check both panes after file indices shift. Keep plot references so restoring the original IDs reconnects them. | `tests/ui/manuscript.spec.ts`, `src-tauri/src/manuscript.rs` |
| Edit or remove a beat | Preserve IDs across edits. Check thread membership before panel removal. Timeline edits spanning chapters and threads use the separate `save_plot` transaction. | `tests/ui/plotting.spec.ts`, `tests/ui/manuscript.spec.ts` |

## Test locally

```bash
cargo test --workspace
cargo test --manifest-path src-tauri/Cargo.toml
pnpm format:check
pnpm lint
pnpm typecheck
pnpm exec playwright install chromium
pnpm test:ui
```

### Repository quality checks

Use Node.js 24 or later, pnpm, the desktop build prerequisites, and a Rust
toolchain with rustfmt and Clippy. Install the additional command-line tools on
macOS with `brew install ruff shellcheck shfmt actionlint yamllint`. On Linux,
install ShellCheck from your package manager, Ruff and yamllint in a Python
virtual environment, and shfmt and actionlint using the Go commands in
`.github/workflows/ci.yml`. CI pins Ruff 0.17.8, yamllint 1.38.0, shfmt 3.15.0
and actionlint 1.7.12.

```bash
pnpm install --frozen-lockfile
pnpm quality
pnpm quality:fix
```

Run `pnpm quality` again after applying fixes. Review the diff, particularly
Markdown and CSS changes. Some diagnostics require manual edits. The PR
checklist also runs tests, coverage, audits and release builds.

- Both Rust workspaces run rustfmt and Clippy with warnings and missing docs
  treated as errors. Run just the desktop checks with `pnpm quality desktop`.
- `pnpm quality portable` runs the non-Rust checks used in Linux CI. These
  include JavaScript and TypeScript, Astro components, Stylelint, Ruff,
  ShellCheck, shfmt, actionlint, yamllint, Taplo and markdownlint.
- Prettier covers frontend code, scripts, HTML, JSON and YAML. JSON validation
  checks the Tauri configuration against the CLI schema, desktop commands
  against the menu contract, and guide groups against the navigation format.
- Checks target maintained sources. Generated files, lockfiles, vendor patches,
  license text, manuscript examples, templates and data fixtures stay untouched.
  Markdown permits inline HTML, long lines, screenshot captions and literal
  spaces in editor shortcuts. CSS selector order follows the application cascade.

### TypeScript checks

CI and the PR checklist include the same frontend checks. Run `pnpm lint:fix`
to apply safe Oxlint fixes, then `pnpm format` to apply Prettier. Review any
remaining diagnostics. Warnings fail the lint check.

Strict type checking covers the app, Playwright tests, root configuration and
website. The website uses a separate TypeScript project to isolate Astro's asset
types from Vite's. Oxlint checks React hooks, unused code, floating promises and
explicit `any`. The app, website and build configurations also enforce type-aware
checks on unsafe uses of `any`. Playwright mocks use dynamic browser bridges and
are outside that additional rule set. Document exported declarations in
`src/types/` with a JSDoc comment describing the contract.

### DOCX rendering

Linux CI also runs the export fixture through headless LibreOffice. To run
it locally, put LibreOffice Writer's `soffice` on PATH and use a Python 3
virtual environment with `pypdf` installed.

```bash
python3 -m pip install 'pypdf>=5,<7'
cargo test --locked -p threadmark-core --lib libreoffice_renders_docx -- --ignored
```

The test renders Standard Manuscript without a title page and Reading Copy
with one. It checks running headers, page numbers, chapter pagination,
numbered and nested lists, scene separators, Unicode and the external link. It uses a
temporary LibreOffice profile and leaves the vault untouched. The default
Rust suite checks the DOCX package directly without these dependencies.

For manual checks, copy [the export fixture](../crates/core/tests/fixtures/export)
to a temporary folder before opening it as a vault. Save outside the copy.
On each platform, cancel once, save both presets and decline an overwrite.
Compare the Markdown and book.yaml with the originals. Open each export in
Word and LibreOffice, record the version and any repair prompts, and verify
the following results for [#169](https://github.com/ChristopherScottDenny/threadmark/issues/169).

- Standard Manuscript has two pages with a centered `#`. Reading Copy with
  the title page enabled has three pages and a centered `* * *`.
- The title page has no header. The first chapter starts at page 1 and the
  second at page 2. The list begins at 3 and has a nested bullet.
- Edit a paragraph, check the accented dialogue and confirm that no
  `private` markers appear in any part of the unzipped package.

## Pull request checks

Run the local CI checklist before opening or updating a pull request:

```bash
git fetch origin develop
scripts/pr-checklist.sh --base-ref origin/develop
```

The script scans changes against `origin/develop` by default. Fetch `main` and use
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

After the required checks pass on a push to `develop`, CI combines the three
line counts in the `coverage-counts` artifact. The [README](../README.md)
badges show the percentage of covered lines for each component, rounded to
one decimal place. The [published counts](https://christopherscottdenny.github.io/threadmark/coverage/coverage.json)
include the commit and GitHub Actions run ID. Each run retains its detailed
HTML reports as separate artifacts.

Follow the [Git workflow](GIT_WORKFLOW.md) for branch names and PR targets.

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
See [release preparation and signing](GIT_WORKFLOW.md#releases) for
version updates, optional credentials and tag publication.

## Verify distribution notices

The desktop packaging command and CLI release workflow generate notices for
the selected target. To inspect a list locally, run the following from the
repository root, substituting your Rust target as needed.

```bash
node scripts/notices.mjs cli aarch64-apple-darwin target/notices/cli
node scripts/notices.mjs desktop aarch64-apple-darwin target/notices/desktop
```

Review the generated Rust reports and [supplemental licenses](../licenses/README.md)
on dependency updates. Vite writes frontend notices for both the app and the
documentation site. Run `pnpm version:sync` to refresh the two Rust crate copies
of the AGPL if the root license changes.

Before publishing, inspect the [expected files](../THIRD_PARTY_NOTICES.md) in
each finished download. Check that recipients can access the matching source,
build scripts, lockfiles and dependency sources linked from the release. Include
source for any local dependency changes. Review newly bundled libraries, fonts,
models and artwork separately.

## Documentation site

The public documentation site is built with Astro Starlight from the guides in
`docs/`. Preview it locally with `pnpm docs:dev`; verify a production build
with `pnpm docs:build`. Run `pnpm --filter @threadmark/docs preview` to try the
version selector at `/threadmark/`. The dev server shows only the working copy.

The Pages build uses the highest stable `vX.Y.Z` tag for each minor series.
The latest series lives at `/threadmark/`, older ones at paths like
`/threadmark/v0.4/`, and Next at `/threadmark/next/`. Next uses the working
copy locally and `origin/develop` in CI. Fetch tags before building locally.
Without tags, the working copy is the only version.

A successful CI push run on `develop` triggers the Documentation workflow.
It publishes the site and three coverage badges in one Pages deployment.
Pull requests do not publish. Release tags, documentation changes on `main`
and manual rebuilds use the latest successful `develop` push. If its artifact
has expired, these rebuilds reuse the last published counts. To preview the
badges locally, download the `coverage-counts` artifact and run
`node scripts/coverage-badges.mjs coverage.json website/dist/coverage`
after `pnpm docs:build`.

Allow both branches and release tags in the GitHub Pages environment deployment rules.
Enable **Settings → Pages → Build and deployment → GitHub Actions** in the
repository before the first deployment.

Desktop builds enable the core `gline-ner` feature. Use `pnpm build:desktop`
for release packaging. The build and development scripts use curl to cache
Microsoft's pinned ONNX Runtime 1.20.1 NuGet package under the ignored
`src-tauri/runtime/` directory. The installer includes the target's native
library and notices. Model weights are downloaded separately by the user.
The CLI uses its own settings and model paths.

## Publish the CLI

For a new version, publish `threadmark-core` first and then `threadmark-cli`
with `cargo publish -p threadmark-core` and `cargo publish -p threadmark-cli`.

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
on Linux. `THREADMARK_SETTINGS` overrides the path.

With **Settings → Theme** set to **Default**, add `theme = "nord-dark"` above all TOML
sections and restart Threadmark for Nord Dark. The existing `"nord"` value also
selects Nord Dark. Other choices include `"nord-light"`, `"light"` and `"dark"`.
The theme shortcut switches modes for the session. Remove the setting to
resume remembering the last locally saved mode.

For GLiNER, create:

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

## Regenerate public screenshots

After installing the workspace dependencies, run `pnpm exec playwright install chromium`
once and then `pnpm screenshots`. Leave port 1438 free for the local Vite server.
The command refreshes 17 application images in [docs/screenshots](screenshots/).
The three macOS installation screenshots are maintained separately.
Review them at full size before publishing. System fonts can vary across machines.

Edit the fictional Tide Atlas manuscript and scenes in
[public.screenshots.ts](../tests/ui/public.screenshots.ts). The renderer uses the
real frontend in Chromium with simulated Tauri responses for the vault, settings,
checklist, plot threads, manuscript outline, analysis and revision history. It never opens a local manuscript or captures OS window chrome.
