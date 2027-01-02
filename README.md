<h1>
  <img src="src-tauri/icons/32x32.png" alt="Threadmark Icon" width="32" align="center" />
  Threadmark
</h1>

[![CI on develop](https://github.com/ChristopherScottDenny/threadmark/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/ChristopherScottDenny/threadmark/actions/workflows/ci.yml?query=branch%3Adevelop)
[![Rust core and CLI line coverage on develop](https://christopherscottdenny.github.io/threadmark/coverage/core.svg)](https://github.com/ChristopherScottDenny/threadmark/actions/workflows/ci.yml?query=branch%3Adevelop+event%3Apush)
[![Desktop line coverage on develop](https://christopherscottdenny.github.io/threadmark/coverage/desktop.svg)](https://github.com/ChristopherScottDenny/threadmark/actions/workflows/ci.yml?query=branch%3Adevelop+event%3Apush)
[![UI line coverage on develop](https://christopherscottdenny.github.io/threadmark/coverage/ui.svg)](https://github.com/ChristopherScottDenny/threadmark/actions/workflows/ci.yml?query=branch%3Adevelop+event%3Apush)
[![Documentation on develop](https://github.com/ChristopherScottDenny/threadmark/actions/workflows/docs.yml/badge.svg?branch=develop)](https://github.com/ChristopherScottDenny/threadmark/actions/workflows/docs.yml?query=branch%3Adevelop)
[![Latest release](https://img.shields.io/github/v/release/ChristopherScottDenny/threadmark)](https://github.com/ChristopherScottDenny/threadmark/releases/latest)
[![View changelog](https://img.shields.io/badge/changelog-view-blue)](CHANGELOG.md)
[![View roadmap](https://img.shields.io/badge/roadmap-view-blue)](docs/ROADMAP.md)
[![Support Threadmark on Ko-fi](https://img.shields.io/badge/Support%20on-Ko--fi-ff5e5b?logo=kofi&logoColor=white)](https://ko-fi.com/christopherdenny)
[![License AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

> [!WARNING]
> **Active Development:** This project is currently in active early development. Features, file formats, and APIs are subject to breaking changes without notice. Please back up your files regularly before using it with important work.

Threadmark is a local-first writing studio for novels. Keep your chapters,
characters, places, and items together in a folder of Markdown files you can open
in any editor.

[Documentation](https://christopherscottdenny.github.io/threadmark/) · [Writer’s guide](docs/WRITING.md) · [Release notes](CHANGELOG.md) · [Get stable release emails](https://buttondown.com/threadmark) · [Roadmap](docs/ROADMAP.md) · [Feature comparison](docs/COMPETITIVE_ANALYSIS.md)

![The chapter editor with the chapter list and Story Bible open on the left](docs/screenshots/hero.webp)

## Get started

The desktop editor is in development. Check [GitHub Releases](https://github.com/ChristopherScottDenny/threadmark/releases)
for available builds or [run Threadmark from source](docs/DEVELOPMENT.md#run-locally).

1. Choose **Quick Start** for an untitled project, or **Create vault**
   to choose a name and parent folder.
2. A new vault opens with a blank chapter. Write a paragraph, then press
   Enter twice to start a new scene. Choose **+ New** beside **Chapters** when you’re ready for the next chapter.
3. Open the [command palette](docs/WRITING.md#find-a-command) with
   **Cmd+Shift+P** on macOS or **Ctrl+Shift+P** on Windows and Linux.

Prefer to explore an existing project? [Try the sample chapter](docs/WRITING.md#open-a-project)
or choose **Start with an example** in the Vault Manager for an editable
copy of [*The Dead Man's Key*](examples/README.md), a five-chapter Nolan Voss
mystery with linked Story Bible entries and five plot threads.

## Release plans

The guides below cover the development build. [v0.5 — Plotting, Export & Revision](https://github.com/ChristopherScottDenny/threadmark/milestone/5)
is in validation. [v0.6 — Editing & Story Planning](https://github.com/ChristopherScottDenny/threadmark/milestone/7)
is planned to add project-wide Find & Replace, private inline comments and more scene planning tools.

## Writing with Threadmark

| Task | What you can do |
| --- | --- |
| [Follow the recommended workflow](docs/WRITING.md#recommended-writing-workflow) | Draft a scene, group chapters into acts and trace a beat across plot threads in the Janus example. |
| [Organize a draft](docs/WRITING.md#manage-chapters-and-scenes) | Insert or duplicate chapters and scenes, and recover deleted drafts from Manuscript Trash. |
| [Plot a story](docs/WRITING.md#story-timeline) | Map beats across chapters, share a beat between plot threads, and assign a different milestone in each thread. |
| [Build a Story Bible](docs/WRITING.md#manage-sheets-in-the-story-bible-browser) | Create characters, places, and items from editable templates. Link them by name or alias with `@` or `[[`. |
| [Search a vault](docs/WRITING.md#search-a-vault) | Search across chapters and notes, then narrow results by tag or property. |
| [Keep notes in view](docs/WRITING.md#edit-two-files-at-once) | Open a Story Bible sheet beside your chapter or compare two chapters. |
| [Track progress](docs/WRITING.md#document-properties) | Set word-count and reading-time goals for each chapter in YAML frontmatter. |
| [Check characters and places](docs/WRITING.md#check-characters-and-places) | Find names and aliases on your computer without uploading your manuscript. |
| [Check a chapter](docs/guides/health.md) | Find missing details and unresolved character links, then jump to the field that needs attention. |
| [Export a manuscript](docs/guides/export.md) | Save all or selected chapters offline as a Word document, PDF or EPUB. |
| [Review revisions](docs/WRITING.md#save-a-revision) | Save named local Git revisions, compare drafts, and restore individual edits. |

<details>
<summary>View more screenshots</summary>

**Story Timeline**

![Two plot threads mapped across six chapters of Tide Atlas](docs/screenshots/timeline.webp)

**Manuscript organization**

![Chapters and scenes arranged in two acts](docs/screenshots/organizer.webp)

**Chapter Checklist**

![A chapter with two completed checks and two missing fields](docs/screenshots/checklist.webp)

**Manuscript export**

![Exporting the first two chapters as a Word document](docs/screenshots/export.webp)

**Writing preferences**

![Writing settings for focus and smart punctuation](docs/screenshots/settings.webp)

**Writing with the explorer hidden**

![A chapter with the file explorer tucked away](docs/screenshots/writing.webp)

**Story Bible**

![Mara Vale’s Story Bible sheet with her goals and relationships](docs/screenshots/story-bible.webp)

**Characters and places**

![The Entities panel showing character and place mentions beside the chapter](docs/screenshots/entities.webp)

**Revision history**

![This file history showing two revisions and the First draft milestone](docs/screenshots/history.webp)

**Nord Dark**

![The chapter editor and file explorer in Nord Dark](docs/screenshots/dark.webp)

</details>

For command-line workflows, see the [CLI guide](docs/CLI.md). The
[vault schema](docs/SCHEMA.md) explains the folder layout, YAML fields, and
links between files.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) to report a bug, suggest a feature,
or submit a change. The [developer guide](docs/DEVELOPMENT.md) covers setup
and testing.

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). To report a
vulnerability privately, follow the [security policy](SECURITY.md).

## License

Threadmark is licensed under the **GNU Affero General Public License,
version 3 only** (`AGPL-3.0-only`). The [LICENSE](LICENSE) file contains the
full terms. See [third-party notices](THIRD_PARTY_NOTICES.md) for additional
licensing information about optional dependencies.

### Why we use a Contributor License Agreement

We’d like to keep the option of offering Threadmark through the Apple App
Store someday. A future App Store build may need different distribution
terms. The [Contributor License Agreement (CLA)](CLA.md) gives the maintainer
permission to distribute contributions under the AGPL or other license terms,
so we can explore that option without asking every contributor for permission
again.

You keep ownership of your contributions. The CLA does not change the
AGPL license for the code in this repository. If you submit a pull request,
follow the CLA bot’s instructions to sign.

## Support Threadmark

If Threadmark helps you write, you can [support development on Ko-fi](https://ko-fi.com/christopherdenny).
