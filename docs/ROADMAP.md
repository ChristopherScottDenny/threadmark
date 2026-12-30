# Threadmark Version Roadmap

- **v0.1 — Rust Core Engine (CLI):** `crates/core` library + `cargo test`: `Vault::init` creates the standard `Chapters/`, `StoryBible/Characters/`, `StoryBible/Places/`, and `.threadmark/` layout and ensures the local cache is ignored by Git; `.md`/YAML parser (`gray_matter`), `git2` init/commit/diff, disposable `.threadmark/index.sqlite` (`rusqlite`), and stubbed `EntityExtractor` trait.
- **v0.2 — Tauri Editor Shell:** Tauri v2, React and Milkdown Crepe. The [desktop editor](WRITING.md) on `develop` includes a vault explorer, inline scenes, smart typography, word counts, editable properties, manual entity analysis and local Git revisions.
  - The editor also supports debounced vault autosave, external reload, Focus Mode and split-pane editing. Planned editor work includes spellcheck with a Story Bible dictionary.
- **v0.3 — Live NER & Story Bible:** On `develop`, writers can opt into local paragraph recognition, link names with Cmd+. or Ctrl+., create and search Markdown sheets, edit YAML aliases and navigate saved appearances by scene. See the [writing guide](WRITING.md#check-characters-and-places) and [validation results](EDITOR_PERFORMANCE.md#v03-validation).
- **[v0.4 — Search](https://github.com/ChristopherScottDenny/threadmark/milestone/4)**
  - Open [global search](https://github.com/ChristopherScottDenny/threadmark/issues/126) from the command palette or a keyboard shortcut. The sidebar groups excerpts in manuscript order and stays open as writers jump between matches. Search the whole vault, the manuscript or the Story Bible.
  - [Combine text and metadata](https://github.com/ChristopherScottDenny/threadmark/issues/132) with [Boolean queries](https://github.com/ChristopherScottDenny/threadmark/issues/130). For example, `tag: Car AND “door slammed”` finds documents tagged Car that contain the exact phrase. [Tag and YAML filters](https://github.com/ChristopherScottDenny/threadmark/issues/129) support custom properties, with [suggestions](https://github.com/ChristopherScottDenny/threadmark/issues/133) for fields and values. [Optional fuzzy matching](https://github.com/ChristopherScottDenny/threadmark/issues/134) tolerates typos in prose while keeping filters exact.
  - Search runs offline in Rust using [SQLite FTS5](https://github.com/ChristopherScottDenny/threadmark/issues/125) in the rebuildable vault cache. [Unsaved edits](https://github.com/ChristopherScottDenny/threadmark/issues/131) from both panes take precedence over saved results. Markdown remains the source of truth.
  - [Find](https://github.com/ChristopherScottDenny/threadmark/issues/127) searches the active pane’s live text with case, whole-word and fuzzy options. [Quick Open](https://github.com/ChristopherScottDenny/threadmark/issues/128) supports fuzzy matching on titles and paths.
- **[Next priority — DOCX export](https://github.com/ChristopherScottDenny/threadmark/issues/164)** (planned ahead of v0.5)
  - Save the whole manuscript or selected chapters as one editable Word document, offline. Include current edits from both panes, preserve chapter order and formatting, and keep private notes, beats, frontmatter and Story Bible sheets out of the exported copy.
  - [Compile the manuscript](https://github.com/ChristopherScottDenny/threadmark/issues/165) in Rust and [write DOCX files](https://github.com/ChristopherScottDenny/threadmark/issues/166) without requiring Word or Pandoc. Reuse the manuscript model for later formats.
  - Choose [Standard Manuscript or Reading Copy](https://github.com/ChristopherScottDenny/threadmark/issues/167) in the [desktop export dialog](https://github.com/ChristopherScottDenny/threadmark/issues/168). Use Book Properties for an optional title page, customize scene separators and include running headers and page numbers.
  - [Validate both presets](https://github.com/ChristopherScottDenny/threadmark/issues/169) in Word and LibreOffice and document the workflow before release.
- **[v0.5 — Export & Revision](https://github.com/ChristopherScottDenny/threadmark/milestone/5)** includes drag-and-drop scene ordering, project-wide Find & Replace, `%% comments %%`, EPUB and Typst PDF export.
- **v1.0 — Public Open-Core Release:** Bundled quantized ONNX NER (`ort` + `tokenizers`), GitHub Actions cross-platform installers (`.dmg`, `.msi`, `.AppImage`), and optional paid signed auto-updates / cloud Git sync.

## Unscheduled work

- **Writer Git** includes idle auto-checkpoints, word-count prose diffs and “Alternate Scene” branching.
- **BYOK AI** includes OS `keyring` storage and a unified OpenAI/Ollama Structured Outputs client with a diff preview for approval.

### Story Timeline

The first release focuses on visual plotting. Open **Story Timeline** below
the editor and use **+ Beat** in a chapter to create a beat. After saving,
create a thread with **+ Thread**. Use **＋** beside a thread to link an
existing beat and choose a milestone. A beat can serve different purposes
in different threads.

Double-click an empty cell beside a beat or choose **＋** in an empty
chapter cell on a thread row to create a beat. The inspector preselects
the thread. Saving appends a comment to the chosen chapter without
switching editors. Before the first thread exists, use the **New beat** row.

Choose the pencil beside a beat to inspect it. Edit its label, description
and status, then choose a milestone, link without a milestone or remove the
link for each thread. Save applies all changes together. Undo timeline edit
restores both the beat and its memberships.

Use **−** and **+** to zoom or **Fit manuscript** to follow the window
width. Select the percentage to restore 100%. At narrow widths, numbered
columns replace titles and the **↔** control remains available for resizing.

Select a bar to jump to the beat. Drag its center to move it or its edge
to resize it. The **↔** button opens the same chapter selectors by keyboard.
Review the destinations and save. Moving a start places its comment at the
top of the new chapter and moving an end puts it at the bottom. Both changes
apply across all linked threads. **Undo timeline edit** reverses the latest
timeline operation while the saved files still match. See [the Markdown
schema](SCHEMA.md#inline-beat-identity-and-plot-threads) for storage and repair.

The next phase adds character and place appearances.

- Lay out chapters horizontally in the same order as the explorer, including
  chapters with no mentions. Highlight the active pane’s chapter. Selecting
  a chapter marker opens that file.
- Give each character or place a row using its theme-aware Properties color.
  Use solid markers for explicit wikilinks and hollow markers for detected
  mentions. Leave gaps empty. A mention alone does not establish that a
  character is physically present in a scene.
- Show counts, scene numbers and excerpts on hover or keyboard focus. Let
  writers select a passage to jump to it. Support filtering by name or type
  and zooming from chapters to scenes.

**Implementation notes.** Start with saved manuscript order. Reuse the
`useVaultLinks` index in `src/VaultLinks.tsx`. Group `EditorEntity.appearances`
by entity key, chapter path and scene. Each appearance already records whether
it is linked, so counting backlinks again would duplicate markers. Refresh
after saves and reuse the passage navigation in `src/Appearances.tsx` and
`propertyColor` in `src/PropertyList.tsx`. No new frontmatter is needed.

Test chapter reordering, aliases, mixed linked and detected mentions in one
scene, repeated names, empty chapters and navigation with both panes open.

**Later exploration.** A separate story chronology could show flashbacks and
parallel events in fictional time. First define how authors would record
event order, simultaneous events and unknown dates in portable Markdown.
