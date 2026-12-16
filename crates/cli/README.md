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

## Usage

```text
threadmark init <path> [--with-example-chapter]
threadmark history <status|diff|snapshot> [--vault <path>] [-m <message>]
```

Run `threadmark --help` for command help.
