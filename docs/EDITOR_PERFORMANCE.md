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

## Chapter titles and scene IDs, December 2026

The tables compare commit `60828af` on develop with the chapter-title working
tree on the same Mac. Values are medians in milliseconds, with develop first
and the working tree second. Runs alternated between the two builds. Each
browser ran three times per build. The Rust save check ran 17 times per
build, with 20 saves per chapter size in each run.

| Browser | Words | Mount | Edit p95 | Serialize | Scroll interval p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium | 3,000 | 51.7 → 53.5 | 2.2 → 0.8 | 9.5 → 4.2 | 16.7 → 16.7 |
| Chromium | 15,000 | 137.6 → 125.5 | 2.8 → 3.3 | 5.8 → 4.4 | 16.7 → 16.7 |
| Chromium | 30,000 | 250.6 → 248.6 | 1.7 → 1.9 | 1.7 → 1.7 | 16.7 → 16.7 |
| WebKit | 3,000 | 62 → 63 | 2 → 2 | 5 → 5 | 17 → 18 |
| WebKit | 15,000 | 142 → 139 | 2 → 2 | 2 → 2 | 18 → 18 |
| WebKit | 30,000 | 235 → 229 | 2 → 2 | 2 → 2 | 18 → 18 |

| Words | Save p95 | Dictionary batch | Single paragraph p95 |
| ---: | ---: | ---: | ---: |
| 3,000 | 4.46 → 4.10 | 1.51 → 1.52 | 0.104 → 0.116 |
| 15,000 | 5.10 → 5.10 | 6.96 → 7.10 | 0.112 → 0.109 |
| 30,000 | 6.04 → 6.02 | 13.75 → 13.89 | 0.117 → 0.108 |

The 15k medians met all editor budgets. Chromium edit p95 at 15k was
higher than the v0.3 result of 1.1 ms on both builds. The current runs
ranged from 2.5 to 4.2 ms and develop ranged from 2.4 to 3.1 ms.
Chromium collected all 12 replaced views. Both browsers passed the
incremental analysis check.

The following results and the dictionary columns above use five paired
release runs per build. Run the index command below and
`cargo test --release -p threadmark-core --lib chapter_planning_performance -- --ignored --nocapture`.

| Operation | Develop | Working tree |
| --- | ---: | ---: |
| Strict validation, 500 scenes | 7.70 | 8.96 |
| Rebuild, 120k words | 278.11 | 281.24 |
| Refresh one changed chapter | 30.79 | 30.55 |
| Literal / fuzzy door | 9.95 / 12.26 | 9.86 / 11.78 |
| Fuzzy slamed / phrase | 14.60 / 14.78 | 14.04 / 14.46 |
| Distinct vocabulary, door / slamed / traveler00001 | 13.67 / 1.06 / 12.84 | 13.29 / 1.03 / 12.44 |
| Plan 50,000 pre-tokenized words | 0.213 | 0.212 |

Strict validation took an extra 1.27 ms (+16.5% using unrounded times).
The new check parses marked chapters for duplicate scene IDs. The same
fixture ran on both builds, with 100 chapters of five scenes each and
120,000 words. Each measurement averages ten validations. The develop
build did less validation on those same files. Ordinary editor refresh
skips this strict check.

## Vault search

Run the search and scene validation benchmarks from the repository root.
Each uses a temporary vault.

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
