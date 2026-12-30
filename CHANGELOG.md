# Threadmark release notes

## v0.4.0 (unreleased)

This first preview includes the desktop writing studio and the command-line
tools. Start with a copy of your project. File formats and editing behavior
may change during early development.

### Draft and revise

- Write chapters and scenes in Markdown. Add story beats, track word goals,
  and open notes alongside a draft.
- Use the Story Timeline to create color-coded plot threads, share beats
  across threads, and drag or resize chapter ranges.
- Use `threadmark plot` to manage beats and threads from the command line.
  `threadmark validate` now checks plot references and ranges.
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
Trash. See the [writer’s guide](docs/WRITING.md) for recovery instructions
and the [CLI guide](docs/CLI.md) for command-line examples.
