# Threadmark CLI

The `threadmark` command initializes and manages local-first Markdown writing
projects. Chapters and Story Bible files remain ordinary Markdown with YAML
frontmatter.

## Install

With Rust and Cargo installed:

```bash
cargo install threadmark-cli
```

Prebuilt binaries for macOS, Windows, and Linux are available from the
[GitHub Releases page](https://github.com/ChristopherScottDenny/threadmark/releases).

## Try a sample vault

```bash
threadmark init my-novel --with-example-chapter
threadmark stats my-novel/Chapters/chapter-001.md
threadmark goal show my-novel --chapter chapter-001.md
threadmark index rebuild my-novel
```

Run `threadmark --help` for the command list. The
[CLI guide](https://christopherscottdenny.github.io/threadmark/cli/)
covers writing goals, local Git snapshots, entity extraction, and logs.
