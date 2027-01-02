# Threadmark release notes

## Unreleased

## v0.5.0-rc.1 - 2027-01-02

**v0.5.0-rc.1 is a release candidate for testing. Back up your vault before trying it.**

### Highlights

Threadmark v0.5.0 adds tools for plotting, export and revision. Trace a subplot
across chapters, move scenes with their prose and share a reading copy
without sending your vault.

### Added

- Read release notes offline from the Help menu or command palette.
- Map beats across chapters in Story Timeline. Share a beat across plot
  threads, give it a different milestone in each thread and detach the
  timeline to a second display.
- Turn on the appearance heatmap to see where characters and places are mentioned.
- Group chapters into acts and move chapters, scenes and beats together with their text.
- Export all or selected chapters offline as editable Word documents,
  US Letter PDF reading copies or reflowable EPUB books. The desktop
  dialog includes pending edits from both panes.
- Browse the vault’s revision history, mark milestones and see which files
  changed since your last revision.
- Use the Chapter Checklist to find missing properties and unresolved character links.
- Open a read-only reference beside the draft, including another view of the same file.
- Explore a writable copy of the example novel *The Dead Man’s Key*.
- Expand native commands and prepare release documentation and automation
- Add desktop release notes, numbered candidates and stable release emails

### Changed

- Find commands in native menus and search Settings. Set application defaults
  and override proofreading and checklist preferences for individual vaults.

### Fixed

- Keep chapter titles and navigation in sync with manuscript edits.
- Resolve the vault path before saving plot changes on Windows.
- Retry macOS disk image creation when the mounted volume is still busy.

### CLI

- Export, search, proofread and validate saved manuscripts. Inspect outlines,
  manage threads and beats, and check chapter completeness from the terminal.

### Security

- Updated the YAML parser, HTML sanitizer and export dependencies to address
  dependency audit findings.

### Documentation

- Browse versioned guides for released builds and the development version.

## v0.4.0 - 2026-12-29

This first preview includes the desktop writing studio and the command-line
tools. Start with a copy of your project. File formats and editing behavior
may change during early development.

### Draft and revise

- Write chapters and scenes in Markdown. Add story beats, track word goals,
  and open notes alongside a draft.
- Insert, rename, and duplicate chapters or scenes in the explorer. Restore
  deleted chapters and scenes from Manuscript Trash.
- Search across the vault by phrase, tag, or property. Compare saved local
  Git revisions and restore individual edits.
- Headings now align left, with the largest type for H1 and progressively
  smaller sizes through H6.

### Keep track of names

- Create characters, places, and items from editable Story Bible templates.
  Restore deleted sheets from Story Bible Trash.
- Type `@` to choose a name or alias, or `[[` to link by the primary name.
  Scene and beat fields filter suggestions by the kind of entry they accept.
- Confirmed links populate the chapter’s Characters and Places lists.
  Remove the last link before removing a linked name from the list.
- Match a detected name to an existing sheet. Local recognition covers
  characters and places. Link items explicitly.

### Before you start

Keep a separate backup of the entire vault. Local Git revisions exclude
Trash. See the [writer’s guide](https://github.com/ChristopherScottDenny/threadmark/blob/v0.4.0/docs/WRITING.md) for recovery instructions
and the [CLI guide](https://github.com/ChristopherScottDenny/threadmark/blob/v0.4.0/docs/CLI.md) for command-line examples.
