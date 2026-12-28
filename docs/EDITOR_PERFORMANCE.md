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

Run both offline benchmarks from the repository root. Each uses a temporary vault.

```sh
cargo test --release -p threadmark-core --test index benchmark_ -- --ignored --nocapture --test-threads=1
```

A local macOS run with 100 chapters of 100 identical 12-word paragraphs
(120,000 words) took 307 ms to rebuild and validate the SQLite cache and
34 ms to refresh after changing one chapter. Each query matched all 10,000
paragraphs. Mean times over ten runs per query were as follows.

| Query | Mean time |
| --- | ---: |
| `door` | 10.4 ms |
| `door~` | 12.3 ms |
| `slamed~` | 14.6 ms |
| `“door slamed”~` | 15.1 ms |

A second vault contained 10,000 paragraphs with a different numbered
traveler in each one. The benchmark counted 10,013 distinct words in
the indexed paragraphs. It measured how many different spellings each
query matched, including the exact spelling when present.

| Query | Distinct spellings matched | Mean time over ten runs |
| --- | ---: | ---: |
| `door~` | 1 | 13.9 ms |
| `slamed~` | 4 | 1.2 ms |
| `traveler00001~` | 523 | 12.8 ms |

Times include opening SQLite and building UTF-16 ranges. They exclude
Tauri serialization, debounce and rendering. These synthetic workloads
measure one machine. A large result set can take longer to display.

### Fuzzy matching limits

The matcher allows one insertion, deletion or substitution at 4–9 characters
and two at 10–80. Other lengths use literal matching. For an edit budget
of *k*, the search splits an ASCII term into *k + 1* pieces. At least one
piece survives unchanged, so the SQLite trigram index can narrow the
paragraphs to check. Adjacent words in phrases stay in their original order.

If any piece has fewer than three characters, a fuzzy term needs Unicode
case handling, or the query would generate more than 128 index clauses,
the search checks stored paragraphs directly. Each fuzzy term caches up to
4,096 distinct candidate spellings for the duration of the query. Additional
spellings are still checked. Unsaved text always bypasses the index.
