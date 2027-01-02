# Threadmark Version Roadmap

- **v0.1 — Rust Core Engine (CLI):** `crates/core` library + `cargo test`: `Vault::init` creates the standard `Chapters/`, `StoryBible/Characters/`, `StoryBible/Places/`, and `.threadmark/` layout and ensures the local cache is ignored by Git; `.md`/YAML parser (`gray_matter`), `git2` init/commit/diff, disposable `.threadmark/index.sqlite` (`rusqlite`), and stubbed `EntityExtractor` trait.
- **v0.2 — Tauri Editor Shell:** Tauri v2, React and Milkdown Crepe. The [desktop editor](WRITING.md) on `develop` includes a vault explorer, inline scenes, smart typography, word counts, editable properties, manual entity analysis and local Git revisions.
  - The editor also supports debounced vault autosave, external reload, Focus Mode and split-pane editing. The current editor also supports [proofreading with Story Bible names](guides/preferences.md#proofreading).
- **v0.3 — Live NER & Story Bible:** On `develop`, writers can opt into local paragraph recognition, link names with Cmd+. or Ctrl+., create and search Markdown sheets, edit YAML aliases and navigate saved appearances by scene. See the [writing guide](WRITING.md#check-characters-and-places) and [validation results](EDITOR_PERFORMANCE.md#v03-validation).
- **[v0.4 — Search](https://github.com/ChristopherScottDenny/threadmark/milestone/4)**
  - Open [global search](https://github.com/ChristopherScottDenny/threadmark/issues/126) from the command palette or a keyboard shortcut. The sidebar groups excerpts in manuscript order and stays open as writers jump between matches. Search the whole vault, the manuscript or the Story Bible.
  - [Combine text and metadata](https://github.com/ChristopherScottDenny/threadmark/issues/132) with [Boolean queries](https://github.com/ChristopherScottDenny/threadmark/issues/130). For example, `tag: Car AND “door slammed”` finds documents tagged Car that contain the exact phrase. [Tag and YAML filters](https://github.com/ChristopherScottDenny/threadmark/issues/129) support custom properties, with [suggestions](https://github.com/ChristopherScottDenny/threadmark/issues/133) for fields and values. [Optional fuzzy matching](https://github.com/ChristopherScottDenny/threadmark/issues/134) tolerates typos in prose while keeping filters exact.
  - Search runs offline in Rust using [SQLite FTS5](https://github.com/ChristopherScottDenny/threadmark/issues/125) in the rebuildable vault cache. [Unsaved edits](https://github.com/ChristopherScottDenny/threadmark/issues/131) from both panes take precedence over saved results. Markdown remains the source of truth.
  - [Find](https://github.com/ChristopherScottDenny/threadmark/issues/127) searches the active pane’s live text with case, whole-word and fuzzy options. [Quick Open](https://github.com/ChristopherScottDenny/threadmark/issues/128) supports fuzzy matching on titles and paths.

## [v0.5 — Plotting, Export & Revision](https://github.com/ChristopherScottDenny/threadmark/milestone/5)

This release is in validation. The development build includes the following workflows.

- [Organize the manuscript](guides/chapters.md#organize-the-manuscript) into acts and move chapters, scenes and beats with their prose.
- [Plot the story](guides/timeline.md) with shared beats, thread-specific milestones, a detachable timeline and an optional appearance heatmap. Linked and detected mentions are counted separately. A mention alone does not establish presence in a scene.
- Use the [Chapter Checklist](guides/health.md) to find missing properties and unresolved character links. Choose defaults for the application or override them for a vault.
- [Save revisions](guides/history.md), mark milestones and review changes across the vault.
- [Export a manuscript](guides/export.md) or selected chapters offline as editable DOCX, a PDF reading copy or a reflowable EPUB. The desktop dialog includes pending edits from both panes. The [CLI](CLI.md) works with saved files.
- Use [native menus and keyboard commands](guides/commands.md) to reach manuscript tools, formatting and [writing preferences](guides/preferences.md).

### Release checks

Verify [Word and LibreOffice compatibility](DOCX_VALIDATION.md) for both DOCX presets and [check PDF, EPUB and shared export behavior](https://github.com/ChristopherScottDenny/threadmark/issues/269).
Complete [Story Timeline acceptance](https://github.com/ChristopherScottDenny/threadmark/issues/220) and [desktop menu and Settings checks](https://github.com/ChristopherScottDenny/threadmark/issues/257) across supported platforms.

## [v0.6 — Editing & Story Planning](https://github.com/ChristopherScottDenny/threadmark/milestone/7)

Planned work includes the following improvements.

- Preview [project-wide Find & Replace](https://github.com/ChristopherScottDenny/threadmark/issues/270) and keep [private `%% comments %%`](https://github.com/ChristopherScottDenny/threadmark/issues/271) out of exports.
- [Split and merge chapters and scenes](https://github.com/ChristopherScottDenny/threadmark/issues/192) with structural undo. Plan scenes with [statuses, summaries and a corkboard](https://github.com/ChristopherScottDenny/threadmark/issues/193).
- Extend [timeline navigation](#story-timeline) to individual scenes and passages.
- Expand [PDF presets](https://github.com/ChristopherScottDenny/threadmark/issues/207), [EPUB metadata and cover support](https://github.com/ChristopherScottDenny/threadmark/issues/208) and [export options](https://github.com/ChristopherScottDenny/threadmark/issues/209).
- Add a [dedicated Settings window](https://github.com/ChristopherScottDenny/threadmark/issues/272), [database maintenance and diagnostics](https://github.com/ChristopherScottDenny/threadmark/issues/273) and [per-category resets](https://github.com/ChristopherScottDenny/threadmark/issues/274).

### Story Timeline

Build on the existing [Markdown beat and thread model](SCHEMA.md#inline-beat-identity-and-plot-threads).
Check [appearance counts](https://github.com/ChristopherScottDenny/threadmark/issues/241) after saves and reordering, including aliases and mixed linked and detected mentions.
Let writers [preview excerpts and jump to a passage](https://github.com/ChristopherScottDenny/threadmark/issues/230) by mouse or keyboard.
[Stable scene references](https://github.com/ChristopherScottDenny/threadmark/issues/233) will support [scene zoom and filters](https://github.com/ChristopherScottDenny/threadmark/issues/231).
Further plans include [fictional chronology](https://github.com/ChristopherScottDenny/threadmark/issues/235) alongside manuscript order and [optional continuity and pacing checks](https://github.com/ChristopherScottDenny/threadmark/issues/236).

## Longer-term plans

- **v1.0 — Public Open-Core Release:** Bundled quantized ONNX NER (`ort` + `tokenizers`), GitHub Actions cross-platform installers (`.dmg`, `.msi`, `.AppImage`), and optional paid signed auto-updates / cloud Git sync.

## Unscheduled work

- **Writer Git** includes idle auto-checkpoints, word-count prose diffs and “Alternate Scene” branching.
- **BYOK AI** includes OS `keyring` storage and a unified OpenAI/Ollama Structured Outputs client with a diff preview for approval.
