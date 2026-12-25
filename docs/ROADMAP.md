# Threadmark Version Roadmap

- **v0.1 — Rust Core Engine (CLI):** `crates/core` library + `cargo test`: `Vault::init` creates the standard `Chapters/`, `StoryBible/Characters/`, `StoryBible/Places/`, and `.threadmark/` layout and ensures the local cache is ignored by Git; `.md`/YAML parser (`gray_matter`), `git2` init/commit/diff, disposable `.threadmark/index.sqlite` (`rusqlite`), and stubbed `EntityExtractor` trait.
- **v0.2 — Tauri Editor Shell:** Tauri v2, React and Milkdown Crepe. The [desktop editor](WRITING.md) on `develop` includes a vault explorer, inline scenes, smart typography, word counts, editable properties, manual entity analysis and local Git revisions.
  - The editor also supports debounced vault autosave, external reload, Focus Mode and split-pane editing. Planned editor work includes spellcheck with a Story Bible dictionary.
- **v0.3 — Live NER & Story Bible:** Debounced paragraph NER scan, inline entity underlines, `Cmd+.` `[[wikilink]]` insertion, YAML `aliases` resolution, auto-generated character/place `.md` sheets, and appearance sidebar.
- **v0.4 — Writer Git & BYOK AI:** Idle auto-checkpoints, word-count prose diffs, "Alternate Scene" branching, OS `keyring` storage, and unified OpenAI/Ollama Structured Outputs client with diff-preview approval modal.
- **v0.5 — Export & Revision:** Drag-and-drop scene ordering, project-wide Find & Replace, `%% comments %%`, and pure-Rust compilation to `.docx`, `.epub`, and Typst `.pdf`.
- **v1.0 — Public Open-Core Release:** Bundled quantized ONNX NER (`ort` + `tokenizers`), GitHub Actions cross-platform installers (`.dmg`, `.msi`, `.AppImage`), and optional paid signed auto-updates / cloud Git sync.
