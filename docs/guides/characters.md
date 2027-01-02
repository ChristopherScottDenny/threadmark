---
title: Characters, places and items
---

## Check characters and places

By default, Threadmark analyzes the open chapter after one second of idle time.
The NER indicator in the status bar follows the active chapter even with
the sidebar hidden. **Pending** means Threadmark is waiting for a pause,
**Analyzing…** means a scan is running, and **Ready** means results are current.
Hover for the last scan’s engine or error details. Click the indicator to open
**Entities**.

![The Entities panel showing character and place mentions beside the chapter](../screenshots/entities.webp)

To scan immediately, choose **Refresh** in Entities, **Analyze chapter** in
manual mode, or **Tools → Analyze chapter (entities)**. This manual scan uses the current editor prose, including unsaved
changes, without sending YAML or Markdown formatting to the extractor.
Results group known names and aliases from the Story Bible and list new
discoveries with mention counts. Editing marks the previous results as
outdated. Analysis leaves the manuscript and links unchanged.

## Link a recognized name

With **Live chapter analysis** on, solid purple and green underlines identify
characters and places. A dashed gold line marks a discovery or a name with
multiple matches. Existing wikilinks have dotted underlines. Hover over a
name to see its match and available action. Focus mode hides the underlines.

Place the caret in an underlined name or select it and press **Cmd+.** on
macOS or **Ctrl+.** on Windows and Linux. The shortcut keeps your wording.
For example, linking the alias Elena to Elena Rostova inserts
`[[Elena Rostova|Elena]]`.

- For a shared alias, choose the matching Story Bible entry. Use Tab and
  Enter to choose from the keyboard, or Esc to cancel.
- For a discovery, choose **Match to existing sheet**, **Link only**, **Create character**, or **Create
  place**. Creating a sheet saves pending edits and adds a Markdown file
  under `StoryBible/Characters/` or `StoryBible/Places/`.
- Undo and redo apply to the link in one step. Undo keeps a newly created
  sheet in the vault.

## Create and link an item

Type `[[Silver Compass` in the editor, choose **Create “Silver Compass”**,
add any aliases, and choose **Create item**. For an existing unresolved
wikilink, right-click the link and choose **Create sheet…** and **Create item**.
Threadmark saves the sheet as `StoryBible/Items/Silver Compass.md`.

Use `/item` to find a saved item by name or alias and insert its wikilink.
The Story Bible lists items under **Items**. Only explicit wikilinks count
as item appearances. Adding a sheet leaves automatic prose detection unchanged.

## Navigate saved appearances

Open **Entities → Entire vault** in a chapter. Search by name or alias
and expand an entry to see mentions grouped by chapter and scene. Select
an excerpt to jump to the passage, or choose **Open sheet** for a matching
Story Bible entry.

**Linked** marks an explicit wikilink. **Detected** marks a dictionary match
in saved prose. The scene list excludes metadata, code and ordinary Markdown links.
It updates after saving. Chapter analysis can include unsaved mentions.
The saved dictionary checks individual Markdown text runs. A name split
across formatting, such as `Éva **Stone**`, can be missed. Use an explicit
wikilink when you need a reference to count reliably.

[Adjust recognition settings](/threadmark/guides/recognition/) to change when Threadmark scans a chapter.
