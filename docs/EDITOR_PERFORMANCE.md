# Chapter performance

Run from the repository root with Playwright Chromium and WebKit installed.
Use an idle machine and repeat before diagnosing a regression.

```sh
pnpm build
pnpm benchmark
pnpm benchmark --browser=webkit
PROFILE_VISIBILITY=1 pnpm benchmark
PROFILE_EDITOR=1 cargo test --release --manifest-path src-tauri/Cargo.toml --lib save_ipc -- --nocapture
```

The Vite build rejects rendered CodeMirror, KaTeX and Crepe table UI modules.
Milkdown's GFM parser remains available to read existing tables. The main
JavaScript bundle decreased from 1,938 to 1,109 kB (616 to 357 kB gzip).

## Baseline on macOS

All timings are milliseconds. Each cell with two values lists headless
Chromium first and Playwright WebKit second. The final column uses the
optimized Rust test binary with a real temporary vault and mock Tauri IPC.

| Words | Mount | Edit p95 | Serialize | Scroll interval p95 | Save p95 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 3,000 | 54.9 / 72 | 0.9 / 2 | 4.0 / 5 | 16.8 / 19 | 4.1 |
| 15,000 | 127.9 / 131 | 1.2 / 2 | 2.6 / 2 | 16.7 / 18 | 7.4 |
| 30,000 | 231.3 / 229 | 2.0 / 3 | 1.7 / 2 | 16.8 / 18 | 8.4 |

Before the changes, Chromium mounts took 118.5, 275.3 and 523.4 ms
respectively. This is a development server benchmark of a warm editor
module, including parsing, mounting and layout. It excludes app launch,
vault loading and the surrounding Story Bible UI.

The generated chapters mix headings, quotes, scene breaks, emphasis and
wikilinks. The test performs 60 one-character ProseMirror transactions on
successive animation frames and forces layout. It measures synchronous edit
work separately from the interval between scroll frames. A 60 Hz display
has a nominal interval of 16.67 ms. Input dispatch, compositor latency and
physical keyboard response require native tracing.

Serialization measures the first Markdown request after editing one isolated
paragraph. Structural edits, ambiguous boundaries and reference definitions
fall back to Milkdown's full source-preserving serializer and can take
substantially longer. Automatic updates wait for 500 ms of inactivity.
Explicit saves and navigation always read current editor state.

The Chromium visibility experiment yielded 120.6 ms mount, 1.3 ms edit
and 16.7 ms scroll interval at 15k. Leave content visibility disabled
until there is a repeatable scrolling gain and caret geometry is verified.
There are no backdrop filters on the manuscript scroll surface.

## Native validation

For 15k words target under 150 ms to mount, under 16 ms per edit and
under 20 ms per save. The save benchmark measures the 19th sorted result
of 20 writes including validation, filesystem sync and atomic replacement.
It excludes the native WebView bridge. On macOS WKWebView and Windows
WebView2, trace continuous typing, scrolling, idle autosave and repeated
chapter switches with the native inspector. Check for missed frames,
retained detached views, caret jumps and increasing heap after collection.

The Chromium memory check holds weak references to 12 replaced editors
and requests garbage collection while chapter 13 is active. All 12 were
collected. A separate teardown experiment found the last destroyed view
still reachable five seconds after unmounting the whole editor. This test
does not establish that native process memory returns to its starting value.

## v0.3 validation

The following measurements come from one run on Apple silicon macOS with
Playwright Chromium and WebKit and an optimized Rust test executable.
All values are milliseconds. Browser columns show Chromium / WebKit.
They measure the editor separately from the Rust commands.

| Words | Mount | Edit p95 | Scroll interval p95 | Save p95 | Dictionary batch | Single paragraph p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3,000 | 65.2 / 70 | 0.7 / 2 | 16.8 / 19 | 5.20 | 1.88 | 0.205 |
| 15,000 | 120.5 / 129 | 1.1 / 2 | 16.7 / 17 | 6.95 | 8.06 | 0.125 |
| 30,000 | 244.8 / 216 | 1.7 / 2 | 16.7 / 17 | 6.95 | 16.00 | 0.179 |

Run both browser benchmarks above and the following desktop check.

```sh
PROFILE_EDITOR=1 cargo test --release --manifest-path src-tauri/Cargo.toml --lib -- --nocapture
```

The desktop test uses a temporary vault, mock Tauri IPC and two dictionary
entries with aliases. Each 75-word paragraph has ten matches. The batch
column measures one request. The single-paragraph column measures the 19th
sorted duration of 20 requests with a changing suffix. These values exclude
the configured debounce, native WebView transport and model inference.

A separate browser regression test uses 400 distinct paragraphs and a
simulated extractor. After 60 rapid edits to one paragraph the next scan
submits one paragraph. An unchanged scan submits none. All 400 mentions
remain counted. The detached-view collection test runs in Chromium only.

Before publishing, repeat the native checks above in packaged apps. Verify
dictionary-only operation with networking disabled, then check GLiNER with
installed assets. Confirm that live recognition preserves selection, undo,
autosave and external reload in both panes. These native and model checks
remain separate from the automated results above.

## Vault search

Run the offline benchmark with a temporary vault from the repository root.

```sh
cargo test --release -p threadmark-core --test index benchmark_vault_search -- --ignored --nocapture
```

A local macOS run with 100 chapters of 100 identical 12-word paragraphs
(120,000 words) took 318 ms to rebuild and validate the SQLite cache and
33 ms to refresh after changing one chapter. Each query matched all 10,000
paragraphs. Mean times over ten runs per query were as follows.

| Query | Mean time |
| --- | ---: |
| `door` | 10.2 ms |
| `door~` | 17.7 ms |
| `slamed~` | 15.2 ms |
| `“door slamed”~` | 23.1 ms |

Fuzzy queries scan stored paragraphs. The repeated text in this benchmark
does not measure the effect of a diverse vocabulary. The timer
includes opening the database and building results with UTF-16 ranges.
It excludes Tauri serialization, input debounce and sidebar rendering.
These numbers describe a synthetic workload on one machine.
