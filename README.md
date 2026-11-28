# Threadmark

> Local-first Markdown writing studio with offline Named Entity Recognition (NER) for automatic character & place linking, optional BYOK AI, and built-in Git version control.

## Why Threadmark?
- **100% Plain-Text Portability:** Your chapters and Story Bible live as standard `.md` files with YAML frontmatter—readable in Obsidian, VS Code, or any editor forever.
- **Offline Entity Detection:** Automatically spots characters and places as you draft, resolving nicknames via YAML `aliases` and building a linked Story Bible without sending unpublished manuscripts to the cloud.
- **Writer-Friendly Git:** Invisible draft snapshots, word-count prose diffs, and one-click "Alternate Scene" branches powered by embedded `libgit2`.
- **Optional BYOK AI:** Connect OpenAI, Anthropic, OpenRouter, or local Ollama models using your own key (stored in your OS Keychain) for deep coreference resolution and character sheet summaries.

## Development Status
Currently in **v0.1 (Rust Core Engine)**. See [`docs/ROADMAP.md`](docs/ROADMAP.md) and [`AGENTS.md`](AGENTS.md) for architecture details.

```bash
cargo test --workspace
```
