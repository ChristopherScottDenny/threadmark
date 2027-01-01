---
title: Search and navigation
---

## Quick Open

Click the magnifying glass beside the vault name in Explorer, choose
**File → Quick Open**, or press **Cmd/Ctrl+P**. Type part of a title,
chapter number, filename, path or Story Bible alias. You can skip letters,
so `mrng` finds `Morning`. For searches of four or more characters, Quick Open
also accepts one typo in a title, such as `Mornign` for `Morning`. Exact and
prefix matches appear first. Filter by **Chapters**, **Characters**, **Places** or **Items**
to narrow the list. If multiple files share a title, their relative paths appear
below their names. Hover over any result to see its file path.

Use ← and → to cycle through file types without clearing your search.
Use ↑ and ↓ to highlight a file, Enter to open it, or Esc to cancel.
With a file open, press Shift+Enter on a different file to open it beside
the active one. If the window is already split, this uses the other pane.

Clear the search and choose **All** to see up to five recent files from
this vault session. The active file is marked **Current** in the main list.

## Find in the active document

Press **Cmd/Ctrl+F** or choose **Find in document** from the File menu or
command palette. Select prose first to fill the box with that text. Find
uses the active pane’s current text, including unsaved edits. It searches
across inline formatting and reads the displayed label of a wikilink.
Expressions such as `tag:Car AND` and `word~` are ordinary text here.

The counter shows the current match and total. **Enter** moves forward,
**Shift+Enter** moves backward, and both wrap around. **Escape** clears
the highlights and returns focus to the editor. Switching panes closes Find.

Choose **Aa** for case-sensitive matching, **Whole** for whole words, or
**Fuzzy** to include nearby spellings. You can combine these options.
Fuzzy allows one edit for 4–9 characters and two for 10–80, keeping
phrase words adjacent and in order. Other lengths use literal matching.

## Search a vault

Open **Search** beside **Explorer** or press **Cmd/Ctrl+Shift+F**. To look
up selected prose, choose **Search for selected text** in the command palette.
Threadmark quotes the selection so words like AND are treated literally.

| Query | What it finds |
| --- | --- |
| `door slammed` | Both terms anywhere in the same file |
| `"door slammed"` | The phrase within one paragraph, even across emphasis |
| `tag: Car AND “door slammed”` | That phrase in a file tagged Car |
| `(tag:Car OR tag:Truck) NOT status:draft` | Files with either tag, excluding drafts |
| `pov:"Elena Voss"` | A matching top-level YAML value or list item |
| `path:StoryBible/Characters/` | Files under the specified path |
| `"door slamed"~` | The phrase with a small spelling difference |

Use uppercase operators. NOT takes precedence over AND, then OR. Parentheses
override that order. A space between terms implies AND. In quotes, use
`\"` for a literal double quote and `\\` for a backslash. Quote operator words
to search for them literally, as in `"AND"` or
`status:"OR"`. Straight quotes and paired curly quotes both work. If a
query is incomplete, choose **Go to error** to place the cursor at the
problem. Clear the search box to stop searching.

Property names are case-sensitive. Use `"scene mood":"Quiet night"` for
keys with spaces or punctuation. A dot in a key is literal. Search reads
top-level fields only. The following names have special meanings.

- `tag:` and `tags:` match whole entries in the YAML `tags` list. For example,
  `tag:Car` excludes `Carpet`.
- `character:` searches `characters` and `place:` searches `places`. If a file
  has a custom singular field of the same name, the singular filter searches
  that field. Use the plural filter to search the list directly.
- `path:` matches a vault-relative path prefix, ignoring case. Use a trailing
  slash to restrict matches to a folder.
- `title:` matches the YAML title. A missing title has no filename fallback.

Values match the entire scalar or any one scalar list item, ignoring case.
A file appears once even if several items match. Booleans use `true` and
`false`. Numbers use their JSON spelling, so `count:12` also finds the
string `"12"`, while `count:012` does not match the number 12. Missing
fields, nulls and mappings never match a positive filter. Use `pov:""`
to match an empty string. Consequently
`NOT status:draft` includes files without a status. The fuzzy toggle
applies only to prose.

Type the beginning of a property name to see suggestions. Choose a property
to see values from the active vault, or choose **Search for** to treat the
text as a literal phrase. Use ↑ and ↓ to highlight an option and Enter to
accept it. Tab accepts the highlighted option or the first suggestion.
Escape dismisses the list. Names with spaces are quoted automatically.

Completed filters appear as bordered chips. Click a chip to edit its value
or click × to remove it. Immediately after a chip, press Backspace once
to select it and again to remove it. Press Cmd/Ctrl+A in the search box
to select the full plain-text query, such as `character:"Ada Lee" AND tag:Car`,
for copying or replacement.

Choose **Manuscript** or **Story Bible** to narrow the scope. **Match case**,
**Whole words** and **Fuzzy** apply to prose. Fuzzy matching allows one or
two edits for words or phrases of 4–80 characters. Shorter and longer terms
use literal matching. Within each file, exact matches appear first. Results
labeled **Approximate** highlight the spelling in the manuscript. Search
includes unsaved edits from both panes.
The local index stores saved prose and can be rebuilt from the Markdown files.

Use the arrow keys to move through matches and Enter to open one. Enter in
the search box opens the first visible result. Select a file heading to
collapse its matches. Filters alone show matching files. Switch back to
Explorer and return to Search to resume the same query in this vault.

## Check the local index

With a vault open, select **DB Ready**, **Indexing…** or **DB Error** in
the footer. The panel shows the SQLite file size, chapter and entity counts,
last successful sync and any errors. **Rebuild Index** reads the saved
Markdown files and replaces the disposable index. Save pending edits first
if you want them included. Fix any reported invalid files before rebuilding.
