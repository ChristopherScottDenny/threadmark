# Writing studio comparison and feature gaps

Threadmark’s strongest use case is revising a novel offline. A writer can find a
character under an alias, open their sheet beside a chapter, and restore a cut
paragraph from Git while keeping later edits. The chapters and sheets remain
ordinary Markdown files. **The biggest break in that workflow is delivery.**
A writer still needs another tool to turn the vault into a submission-ready book.

This comparison covers Threadmark’s desktop development build at `32242d9`
and product documentation reviewed December 26, 2026. It describes workflows,
not feature counts. **Planned** means listed on the [roadmap](https://github.com/users/ChristopherScottDenny/projects/2/views/3).
**Gap** means missing in this build. A dash means the sources did not establish
support. Features may depend on platform or plan.

## Where the writing lives

A Markdown export gives a writer a copy. A Markdown working folder lets them
edit the original in another app. Likewise, local history can recover edits
without transferring anything to a second device.

| Product | Source license | Working files or library | Revision recovery | Device sync | Phone or tablet |
| --- | --- | --- | --- | --- | --- |
| **Threadmark** | **AGPL-3.0-only** | Local Markdown + YAML vault | Named Git commits, visual comparison and selective restore | **Gap** · local Git only | **Gap** · desktop only |
| Scrivener | Proprietary | Local Scrivener project | Document snapshots with comparison | Dropbox project sync | iPhone, iPad |
| Ulysses | Proprietary | Library or external Markdown folders | Automatic library backups | iCloud library | iPhone, iPad |
| Novelcrafter | Proprietary | Online workspace, connection required | Version history and restore | Shared online workspace | Mobile web |
| Campfire | Proprietary | Online projects with offline desktop editing | Version history and restore | Cloud sync | Mobile app |
| Dabble | Proprietary | Synced projects with offline editing | Version history and restore | Automatic cloud sync | Installable web app on iOS and Android |
| Obsidian | Proprietary core | Local Markdown vault | Sync history or community Git plugin | Paid Obsidian Sync | iOS, Android |
| Manuskript | GPL-3.0-or-later | Local plain-text project, optionally compressed | Project backups | — | Desktop |
| Nuri | AGPLv3 | Local book folders | Git history on save and alternate drafts | Local only | Desktop |
| novelWriter | GPLv3 | Plain text with Markdown-inspired syntax | External version control | External file sync | Desktop |
| bibisco | — | Local projects | Automatic backups, revision comparison in Supporters | Optional Everywhere subscription | Everywhere on phones and tablets |
| Quoll Writer | Apache 2.0 | Desktop projects | Configurable automatic backups | — | Desktop |
| Plottr | Proprietary | Local project or Pro cloud project | Backups | Manual transfer or Pro cloud sync | Pro web, limited phone layout |
| Aeon Timeline | Proprietary | Local timeline file | Desktop auto-backups | File transfer or shared folder | iPhone, iPad |

## Drafting and finishing a manuscript

| Product | Editing | Reference while writing | Proofing | What can leave the app |
| --- | --- | --- | --- | --- |
| **Threadmark** | Visual Markdown with Milkdown Crepe, focus and typewriter modes | Two editable files side by side | Local English spelling and grammar suggestions, vault dictionary | Markdown files today. **Planned** DOCX, EPUB and PDF compilation |
| Scrivener | Rich text | Split editor and research binder | Spellcheck | Compile to Word, EPUB or PDF |
| Ulysses | Markdown XL | Split View on Mac and iPad | Multilingual grammar and style checks | Styled DOCX, EPUB and PDF |
| Novelcrafter | Scene editor | Split or pinned panels | — | DOCX or Markdown, with optional scene summaries |
| Campfire | Manuscript editor | Tagged characters and locations | — | EPUB and PDF |
| Dabble | Formatted scene editor | Story notes and characters | Spelling, grammar and style suggestions | DOCX, Google Docs, web or Markdown |
| Obsidian | Markdown Live Preview or source | Split tabs and linked notes | Spellcheck, optional plugins | Individual notes to PDF, community tools for book assembly |
| Manuskript | Markdown and distraction-free drafting | Character and world notes | Optional proofing dependencies | DOCX and EPUB via Pandoc |
| Nuri | Chapter and section editor | — | — | Assembles a single Markdown file. DOCX, EPUB and PDF on its roadmap |
| novelWriter | Plain text with custom markup | Cross-referenced notes | Spellcheck with system dependencies | Builds manuscripts and outlines from selected documents |
| bibisco | Scene editor | Character and location records | — | PDF, DOCX and TXT in Community |
| Quoll Writer | Scene annotations and notes | Character and location records | Spellcheck and synonym lookup | DOCX, EPUB and HTML |

Plottr and Aeon Timeline primarily help plan a book. Plottr can hand an outline
to Word or Scrivener. Aeon can sync narrative structure with Scrivener or
Ulysses on desktop. Neither handoff is counted here as compiling a finished book.

## Planning and continuity

| Product | Characters and places | Seeing the whole story | Tracking story time |
| --- | --- | --- | --- |
| **Threadmark** | Linked sheets, aliases, offline name recognition and appearances by scene | Chapter navigation and margin beats. **Gap** · no scene board | **Gap** · no date or age calculations |
| Scrivener | Research documents and templates | Corkboard and outliner reorder the manuscript | Custom date metadata |
| Ulysses | Notes and attachments | Groups and ordered sheets | — |
| Novelcrafter | Codex tracks entities and how they change | Matrix view of scenes and plotlines | Codex progressions by story position |
| Campfire | Character sheets, family trees and relationship charts | Chapter index cards and plot templates | Multiple timelines linked to custom calendars |
| Dabble | Character profiles and story notes | Plot Grid aligns scenes with subplots | Plot sequence |
| Obsidian | Wikilinks, backlinks and templates | Freeform Canvas in core | Community timeline plugins |
| Manuskript | Character, plot and world records | Outliner and linked plot threads | Event notes |
| Nuri | — | Drag-and-drop chapter assembly and alternate sections | — |
| novelWriter | Explicit cross-references to notes | Synopses and outlines | — |
| bibisco | Guided character interviews | Storylines in Community, mind maps and analysis in Supporters | Timeline in Supporters |
| Quoll Writer | Character and location records | Plot outline items attached to prose | — |
| Plottr | Character and place cards | Drag-and-drop scene cards across plotlines | Visual sequence of events |
| Aeon Timeline | Character relationships and event participation | Timeline and narrative views | Calculates dates, elapsed time and character ages |

## Smaller competitors to watch

**Nuri is the closest match on version control.** Its README describes automatic
Git history and alternate chapter drafts. It lists side-by-side comparison as
future work. Threadmark already lets a writer restore individual edits from a
named revision. A useful test for both tools is to draft two endings, then
bring one paragraph from the discarded ending into the final chapter.

**novelWriter is the closest match on plain-text fiction projects.** Compare
the effort of explicitly linking a character to each scene with reviewing
Threadmark’s suggested appearances. Try a character who changes names halfway
through the book to see where each approach misses or misidentifies mentions.

**bibisco offers a model for optional sync.** Its desktop projects remain
available offline when a writer cancels Everywhere. **Quoll Writer** offers a
smaller planning idea worth testing first. Let writers jump from an outline
entry directly to the passage it describes.

## What to prioritize

These are product recommendations based on where a writer must leave the app.
They are not a release schedule or a measure of customer demand.

| Priority | Writer’s task | First useful milestone | Benchmark |
| --- | --- | --- | --- |
| 1 | Send a complete draft to an editor | Compile chapters in order to DOCX, preserve scene breaks, and omit YAML and private notes. Follow with EPUB and PDF. | Scrivener Compile, Ulysses export |
| 2 | Move a subplot without losing track of scenes | Show one card per scene grouped by chapter. Let writers reorder cards, preview the resulting text order and undo the move. | Scrivener corkboard, Dabble Plot Grid |
| 3 | Continue on another computer | Show when a vault was last synced and preserve both drafts when offline edits conflict. Keep local-only use available. | Obsidian Sync, Dabble |
| 4 | Check a detail away from the desk | Start with mobile sheet lookup and quick notes. Test offline capture and later reconciliation before full editing. | Novelcrafter mobile web, Dabble |
| 5 | Catch impossible dates | Test whether writers need ages and elapsed time between scenes or a handoff to a dedicated timeline tool. | Aeon Timeline |

**Keep the positioning specific.** Manuskript already offers an open-source
fiction workflow. Nuri also integrates Git. Obsidian combines local Markdown with an optional
Git plugin. Threadmark brings fiction-specific name recognition, linked
reference material and selective Git recovery together without requiring
writers to assemble a plugin stack.

## Evidence and scope

- **Threadmark** · [Vault format](SCHEMA.md), [split editing](WRITING.md#edit-two-files-at-once), [revision review](WRITING.md#review-a-manuscript-against-git), [entity recognition](WRITING.md#check-characters-and-places), [proofing engine](../src-tauri/src/proofing.rs), [license](../LICENSE). The [export command](WRITING.md#story--vault-commands) previews controls and writes no files. Autosave does not create a Git commit.
- **Scrivener** · [Editor, planning, sync and compilation](https://www.literatureandlatte.com/scrivener/overview), [manual and snapshot comparison](https://www.literatureandlatte.com/docs/Scrivener_Manual-Win.pdf#page=292).
- **Ulysses** · [Library and proofing](https://ulysses.app/), [external folders](https://help.ulysses.app/the-library/external-folders), [backups](https://help.ulysses.app/en_US/the-library/backups), [Split View](https://help.ulysses.app/en_US/getting-started/details-and-tips), [export](https://help.ulysses.app/getting-started/first-steps-export-more).
- **Novelcrafter** · [Codex, panels, history and Matrix](https://www.novelcrafter.com/features), [connection requirement](https://www.novelcrafter.com/help/faq/general/can-i-use-nc-in-ofline-mode), [novel export](https://www.novelcrafter.com/help/docs/export/novel).
- **Campfire** · [Planning and worldbuilding](https://www.campfirewriting.com/write), [manuscript tags, history, offline editing and export](https://www.campfirewriting.com/word-processor).
- **Dabble** · [Project and Plot Grid](https://www.dabblewriter.com/docs/getting-started/what-is-dabble), [history](https://www.dabblewriter.com/docs/managing-projects/version-history), [mobile installation](https://www.dabblewriter.com/docs/apps-sync-offline/install-on-mobile), [proofing](https://www.dabblewriter.com/docs/writing-editing/spelling-and-grammar), [export](https://www.dabblewriter.com/docs/import-export-printing/export-your-manuscript).
- **Obsidian** · [Editor](https://obsidian.md/help/edit-and-read), [Canvas](https://obsidian.md/help/plugins/canvas), [Sync and history](https://obsidian.md/sync), [community Git plugin](https://github.com/Vinzent03/obsidian-git).
- **Manuskript** · [Writing and planning](https://www.theologeek.ch/manuskript/), [project format](https://www.theologeek.ch/manuskript/2016/03/31/open-plain-text-file-format/), [license and optional dependencies](https://github.com/olivierkes/manuskript).
- **Plottr** · [Planning tools](https://plottr.com/features/), [desktop and Pro](https://plottr.com/pricing/), [backups](https://docs.plottr.com/article/105-dashboard-backups), [mobile availability](https://docs.plottr.com/article/117-mobile-new-mobile-app-incoming-please-read), [outline export](https://docs.plottr.com/article/66-exporting).
- **Aeon Timeline** · [Platforms, backups and writing integrations](https://www.aeontimeline.com/features/platforms), [file sharing](https://www.aeontimeline.com/guides/exporting-printing-and-sharing), [date and age calculations](https://www.aeontimeline.com/guides/story/work-out-dates-ages-and-story-math).
- **Nuri** · [Project README and roadmap](https://github.com/untacorp/nuri). Features are developer claims, unverified in a running build.
- **novelWriter** · [Desktop editor](https://novelwriter.io/), [file structure and license](https://github.com/saga-soft/novelWriter), [manuscript builder](https://novelwriter.io/_downloads/47b2d1dad60662ef453c8faa962dbb9c/novelWriter-2.6.pdf#page=81), [spellcheck dependencies](https://github.com/saga-soft/novelWriter/issues/2631).
- **bibisco** · [Edition comparison](https://bibisco.com/docs/differences-between-community-and-supporters-editions/), [offline storage and Everywhere](https://bibisco.com/docs/general-faqs/). The current source license was unconfirmed.
- **Quoll Writer** · [Planning, proofing, export and license](https://quollwriter.com/), [desktop downloads](https://quollwriter.com/downloads.html).
