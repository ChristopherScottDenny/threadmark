---
title: Writing in Threadmark
description: Open a vault, write scenes, edit chapter properties, save revisions, and analyze characters and places.
---

<a class="download-button" href="https://github.com/ChristopherScottDenny/threadmark/releases">Download Threadmark on GitHub</a>

Use the [download guide](https://christopherscottdenny.github.io/threadmark/#download-threadmark) to choose the right file for your computer.

## Open a project

A **vault** is a folder containing your chapters and Story Bible. In the
desktop app, choose **Create vault**, enter a name, then choose a parent folder.
Threadmark creates a new subfolder and opens a blank chapter. Existing
folders are never overwritten. Choose **Open vault** for a folder that already contains
`Chapters/` or `StoryBible/`. While writing, use **File** to choose **New vault** or **Open vault**.

To explore a complete story, choose **Start with an example** in the Vault
Manager. Keep the suggested name or enter your own, then choose a parent
folder. Threadmark initializes a new vault and opens chapter one of
*The Dead Man’s Key*. Its three acts, five chapters, Story Bible and plot threads are
yours to edit offline. Choose a different name or location to start again
with a fresh copy.

For a blank chapter in one click, choose **Quick Start**. Threadmark creates
a vault named **Untitled Project** in the Threadmark folder inside Documents.
If that name is taken, the next project becomes **Untitled Project 2**, and
so on. Change the parent folder under **Settings → General → Quick Start**. This
setting only affects future projects.

Every desktop writing session uses a vault. If you open an empty vault,
choose **New chapter** to start. If you close the file picker without
selecting a file, choose **Quick Open** or pick a file in the explorer.

Choose **Switch vault** from **File** or the command
palette, or press Cmd+Shift+O (Ctrl+Shift+O on Windows and Linux).
The Vault Manager shows pinned vaults and up to 20 recent vaults. Search by
name or path, use the arrow keys and press Enter to open a result.
Use **…** beside a vault to pin, unpin, rename or remove it.
**File → Close Vault** returns to the manager and clears the last startup
target while keeping the vault in the list. Threadmark saves both panes before switching. If saving
fails, the current vault stays open. **Rename** changes the display name on
this device. **Show in folder** opens the folder in your file manager.
If a folder has moved, choose **Locate…** to select its new location.
**Remove from list** leaves all files on disk.

Clear **Reopen last vault at startup** in the switcher or on the welcome
screen to start at the picker. By default, Threadmark reopens the last
vault and its most recently modified chapter
or Story Bible file. Edits outside Threadmark count too.

To try a sample project, [install the CLI](https://christopherscottdenny.github.io/threadmark/cli/#installation)
and run the following command in a terminal.

```bash
threadmark init ./my-novel --with-example-chapter
```

Open `my-novel` in the desktop app. The sample chapter has two scenes,
inline story beats, and goals of 3,000 words and 15 minutes of reading
time. The command preserves existing files.

## Recommended writing workflow

Start with one scene and a question you want the reader to ask. For example,
if Nolan’s brother died three years ago, how did he sign a request this morning?
Write until something changes. You can mark that change as a beat and build
the rest of the outline as you go.

### How the manuscript fits together

Open **Explorer → Chapters → Organize** to see the whole manuscript in
reading order. Each level contains the one below it.

| Level | What belongs here | When to start another |
| --- | --- | --- |
| Act (optional) | A group of chapters with a common purpose, such as investigating a disappearance. | The story takes a new direction or the main goal changes. |
| Chapter | One or more scenes that form a reading unit, saved in one file. | You want a reading break, a reveal or a fresh opening. |
| Scene | A continuous stretch of action within a chapter. | Time, place or point of view shifts enough to warrant a break. |
| Beat | A change within a scene, such as a discovery, decision or reversal. | Something changes what a character knows, wants or can do. |

Every chapter starts with one scene. You can write a whole scene without
marking any beats. Use a **note** for a task like “Check the ferry schedule.”
Use a **beat** for an event like “Mara finds a second name on the manifest.”

A **plot thread** follows a question or relationship across scenes and
chapters. It links to beats wherever they occur. A **milestone** describes
what one beat does for one thread. The same discovery can be a turning
point in a family mystery and an early clue in a reporter’s investigation.
There is still only one passage to revise.

A beat’s **status** tracks your writing progress. Start with **Planned**
and change it to **Written** when the passage is drafted. Its milestone
describes its role in the story. For example, an event can be the **Climax**
of one thread while you are still drafting the scene.

### From a blank chapter to a first draft

1. **Set up the next scene.** Give the chapter a working title above the
   prose. In its Explorer menu, choose **Edit first scene**. Write one
   sentence about what the viewpoint character wants. Add a location or
   point of view if it helps you pick up the draft later.
2. **Write the change.** On a blank line just before the action, type
   `/beat` and give it a short label, such as *The ticket vanishes*.
   Write the passage below it. Press Enter twice at the end of a paragraph
   to start a new scene. Choose **+ New** beside **Chapters** for a new chapter.
3. **Keep reference details close.** Type `[[` to link a character, place
   or item to its Story Bible sheet. Click the link and choose **Open in
   Split View** to check a detail while you write.
4. **Follow one question.** Open **Story Timeline** and choose **+ Thread**.
   Name the thread, then use **Link existing beat** to pick the event you
   wrote. Choose a milestone if you know its role and save the thread.
   For later beats, choose **Thread** and **Milestone** in **Story Beat**.
   Use **+ Add thread** when one event advances two storylines.
5. **Group chapters when the larger shape is clear.** In **Organize**,
   choose **+ Act**, describe what changes in that part of the book and
   drop chapters onto the act in reading order. Chapters outside acts
   appear first. Act names and descriptions stay out of the exported book.

### Read the timeline during revision

Each column is a chapter. Expand a colored thread to see a row for each
linked beat. Beats without a thread appear under **Unassigned**.

Read **across** a thread to see when it returns. A long gap may build
suspense, or readers may need a reminder. Read **down** a chapter column
to see which questions it advances. Click a beat bar to read the passage
before deciding what to change.

Save a revision before rearranging the draft. Choose the action that
matches your intent.

- **Change what an event means.** Click the milestone or pencil and edit
  the thread or milestone. The passage stays in place. Choose **Unassigned**
  to remove a link, or **No milestone** to keep the link without a label.
- **Change when an event happens.** Drag the beat to another chapter.
  The highlighted cell shows its destination. The beat takes the prose
  and notes below it up to the next beat, scene break or chapter end.
  Prose before the first beat stays with the scene. Move the whole scene
  in Explorer if you want that opening to travel too.
- **Change the reading order.** Drag a chapter heading left or right.
  This changes the manuscript and export order. Dragging a thread title
  up or down only changes how you view the timeline.

### Try it in the Janus example

Choose **Start with an example** to open a fresh copy of *The Dead Man’s Key*.
Read the story first if you want to avoid spoilers.

1. In **Organize**, find *Act II — The paper trail*. Look under chapter two,
   *The Third Stair*, for the scene *Under the porch*. Its first beat is
   *The biscuit tin*. Moving the scene would take the other three beats in
   *Under the porch* with it. Moving the act would take chapters two to four.
2. In **Story Timeline**, find *Two recovered alive* in chapter three.
   Open its **Story Beat** dialog. It is a **Turning point** for *The missing
   brother* and **Development** for *The journalist*. Close the dialog and
   click either bar to see the same passage.
3. Find *The signed requests* in chapter five. Which three threads reach
   their climax there? Collapse two of them and trace the remaining thread
   back to its introduction.

## Find a command

The sidebars start as icon strips. Click a tool to expand its panel.
The explorer remembers your last layout.

- **Help → Writer’s Guide** opens this guide offline. You can also search for `documentation` in the
  command palette. Search the guide by keyword and select a topic to read it.
- Open **Settings** with **Cmd+,** on macOS or **Ctrl+,** on Windows and Linux.
  Find Settings in the Threadmark menu on macOS or Edit elsewhere. Search
  for a preference such as “font” or “focus”. The sidebar remembers your
  last selection. Changes take effect immediately. Find licenses under
  **About Threadmark**.
- Use **Manuscript** for organization and goals, **Tools** for proofreading
  and entity analysis, and **History** for revisions and trash.
- **View → Command Palette** lets you search by name. Try `goal` in a chapter,
  `diff` in a vault file, or `settings` anywhere. Use ↑ and ↓ to select a
  result, Enter to run it, or Esc to close. Available commands depend on
  the open document.
- In the **desktop menu**, use **File** for vaults, files, revisions, and
  settings, **Edit** for undo and redo, **Writing** for scene breaks, goals,
  and chapter analysis, **Format** for text styles, and **View** for panels
  and writing modes. **Help → Keyboard Shortcuts** lists shortcuts for the
  current document.

Use Cmd on macOS and Ctrl on Windows and Linux.

| Action | Shortcut |
| --- | --- |
| Search commands | Cmd/Ctrl+Shift+P |
| Open a vault | Cmd/Ctrl+O |
| Quick Open | Cmd/Ctrl+P |
| Toggle the file explorer | Cmd/Ctrl+&#92; |
| Save | Cmd/Ctrl+S |
| Find in document | Cmd/Ctrl+F |
| Search entire vault | Cmd/Ctrl+Shift+F |
| Toggle the Properties tab | Cmd/Ctrl+Shift+&#92; |
| Toggle the Entities tab | Cmd/Ctrl+Shift+E |
| Toggle focus mode | Cmd/Ctrl+Shift+J |
| Toggle typewriter scrolling | Cmd/Ctrl+Shift+T |
| Switch between light and dark | Cmd/Ctrl+Shift+D |

## About Threadmark

Choose **Threadmark → About Threadmark** on macOS or **Help → About Threadmark**
on Windows and Linux. You can also search for `version` in the command palette.

Use **Copy build details** when reporting a problem. This includes the version,
UTC build date, build profile, platform, core version and revision, and Tauri
version. It excludes your manuscript and vault path.

Under **Licenses and notices**, select a component to read its license offline.
The full dependency reports are included in packaged desktop releases.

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

## Start a chapter

With a vault open, choose **+ New** beside **Chapters** or **New chapter** in the
command palette. At the end of a paragraph in a chapter, press Enter twice
for a scene break. Press Enter a third time immediately to replace that
break with a new chapter file.

Edit the title above the prose or in **Properties**. Both update the same
chapter title in the explorer and header. The line below the title becomes
more prominent while you edit it. Press Enter to return to the prose.

Every chapter starts with one scene. Its row stays hidden until you add a
break or enter scene details. Choose **Edit first scene** from the chapter
menu to set a title, goal, POV or location without adding a break.
At the beginning of the first paragraph after a divider, press Backspace to
merge into the preceding scene. This keeps the preceding scene’s details and
both scenes’ prose and beats. Undo restores the divider and its details.
Cut and paste a scene with its header to move it. The first paste after a
cut keeps the IDs. Copying or pasting again creates new IDs, so the original
beat keeps its plot thread links.

## Edit two files at once

To keep a character’s notes beside your draft, open a chapter in a vault
that already has a character sheet.

1. Press **Cmd/Ctrl+P** to open **Quick Open**. Choose **Characters** and type
   part of the name. In this example, typing `Mara` finds Mara Vale.

   ![Quick Open filtered to Characters with Mara Vale highlighted](./screenshots/quick-open.webp)

2. Highlight the sheet with ↑ or ↓ and press **Shift+Enter**. The chapter
   stays open beside the character sheet. Pressing Enter alone replaces
   the active file.

   ![The chapter on the left and Mara Vale’s notes on the right](./screenshots/split.webp)

You can also choose **Split view** in the toolbar or command palette, or
**View → Toggle Split View**, then pick a second file from the same vault.
The editors scroll independently and stack vertically in narrow windows.
Use the arrows on either pane title to swap sides or the × to close that pane.

Use Back and Forward beside the explorer button to revisit files in this vault
session. The shortcuts are Cmd+[ and Cmd+] on macOS, Ctrl+[ and Ctrl+] elsewhere.
Click the chapter title beside those buttons to choose a chapter in manuscript
order. Click the scene name or number to choose a scene. After a beat marker,
the header also shows the beat label. Use it to jump between beats in this
scene. The label clears at the next scene and changes
when you reach the next beat. A checkmark shows your current location.
Select the checked item to jump to its start.

To keep a reference beside your draft, check **Read only** before choosing a
file. You can also right-click a file in the explorer and choose **Open read-only
in split view**. Choose the current file to see edits as you write while keeping
another passage in view. You can select and copy text in the reference pane.
Close the writing pane to continue editing the reference file.

With two editable files, click in either pane to make it active. The explorer, properties, word count,
and revision history follow that pane. Opening a third file replaces the
active file. Choosing a file already on screen focuses its pane.

Autosave and **Save file** cover both files. To return to one editor, click in
the file you want to keep open and choose **Close other pane**.

## Write and save

Vault files and property changes save automatically after one second without
edits. Press **Cmd+S** on macOS or **Ctrl+S** elsewhere to save immediately.
Switching files also saves pending edits. Check the footer for save errors;
automatic saving stops after an error until you save successfully.

Use **Toggle file explorer** to hide the chapter list while you write.
Select it again to bring the list back.

![A chapter with the file explorer tucked away](./screenshots/writing.webp)

### Recover from a save error

If another app changes a file, Threadmark reloads it automatically when
you have no pending edits. If your edits conflict with the disk version,
Threadmark keeps your edits open and reports the conflict in the footer.

1. Copy any unsaved prose and record pending property changes somewhere
   safe. **In split view, do this for both panes.**
2. For a temporary problem such as a disconnected drive, restore access
   and try Cmd/Ctrl+S again.
3. To use the version on disk, choose **Discard edits** in the footer and
   confirm. This drops unsaved changes in **both panes** and closes
   the files. Reopen the file and merge in any edits you kept.

Reopen the vault to discover files added or renamed outside Threadmark.

### Check history and progress

Choose **History** beside **Explorer** and **Search** in the left sidebar to
switch between **This file** and **Whole vault**. The clock icon opens History when the
sidebar is collapsed. **Save Revision** opens the vault-wide revision dialog.
You can also click **Saved** in the footer to see the file’s revisions.
Choose a revision to compare it with the current text. Autosaving a file
does not create a Git revision.

Click the centered word count for estimated reading time and percentage
complete for the chapter goal. In the same popup, choose words or seconds
and enter a target. Clear the target to remove it. Switching units converts
the current goal. Estimated reading time rounds up to whole minutes.
Reading speed comes from `writing_goals.wpm` in `book.yaml`, defaulting to 240 words per minute.
The header and footer fade as you type. Move the pointer to reveal them.

## Format your manuscript

Select text to show **Bold**, **Italic**, **Strikethrough**, and **Link**.
Type `/` in a blank paragraph for headings 1–3, quotes, lists, and scene
breaks. Existing deeper headings remain readable. Alt is Option on macOS.

| Action | Markdown | Shortcut |
| --- | --- | --- |
| Italic | `*text*` | Cmd/Ctrl+I |
| Bold | `**text**` | Cmd/Ctrl+B |
| Strikethrough | `~~text~~` | Cmd/Ctrl+Shift+X |
| Inline code | `` `text` `` | Cmd/Ctrl+E |
| Paragraph | Plain text | Cmd/Ctrl+Alt+0 |
| Blockquote | `> text` | Cmd/Ctrl+Shift+. |
| Headings | `# `, `## `, `### ` | Cmd/Ctrl+Alt+1–3 |
| Scene break | `---` on a new line | Enter twice |

Choose **Settings → Appearance** to adjust the font family, size (14–24 px),
line height (1.5–2), and maximum width (60–80 ch). These preferences
apply to vault files on this device. They never enter your
Markdown or Git history. **Reset typography** restores the defaults.

The bundled fonts are **Literata** (default), **Lora**, **Inter**, and
**JetBrains Mono**. They work offline. Inter also appears in the interface.
The app ships the SIL Open Font License and copyright notices for all four
in `THIRD_PARTY_LICENSES/`.

## Story & Vault commands

Type `/` at the start of a blank paragraph. Filter by typing a command,
move with the arrow keys, press Enter to choose, or Escape to dismiss.

| Command | Result |
| --- | --- |
| `/beat` | Add a beat with an optional note. |
| `/scene` | Insert a `***` scene break with optional title, goal, POV and location. |
| `/note` | Add an editorial reminder. Click it to edit. |
| `/epigraph` | Insert a Markdown quote with optional attribution. |
| `/character`, `/location`, `/item`, `/link` | Find indexed people, places, items or any entity by name or alias and insert a wikilink. These pickers do not create sheets. |
| `/goal` | Focus the chapter word target. Saving updates `writing_goals.words` in YAML. |
| `/snapshot` | Save pending vault edits and open the named Git revision dialog. |
| `/export` | Export all or selected chapters as Word, PDF or EPUB. |

### Export a manuscript

In the desktop app, choose **Export manuscript** in the command palette or
type `/export` on a blank line. Choose a **File format**. Check the chapter order, then choose the
entire manuscript or select individual chapters. Export includes pending
edits from both panes and chapter properties. Story Bible sheets, frontmatter,
plot threads, beats, scene notes and editorial comments stay out of the document.

Switching formats keeps the selected chapters and restores your Word settings
when you switch back. All three formats work offline.

- **Word document (.docx)** is the default. Choose a Word layout below.
- **PDF (.pdf)** creates a US Letter reading copy with a running title,
  page numbers and a new page for each chapter. Lists and images are unsupported.
- **EPUB (.epub)** creates a reflowable ebook with chapter navigation and
  book metadata. Links retain their text. Images are unsupported.

Choose **Export** to pick a destination. The suggested filename uses the book
title or vault name and the selected extension. Cancel the picker to return
to your selections. Export creates a separate copy. Editing that copy in
Word won’t update the Markdown chapters. If a chapter changed on disk,
copy any unsaved edits before reopening the vault to review the changes.

#### Word layouts

| Preset | Body font | Line spacing | Margins | First-line indent | Scene break |
|---|---|---|---|---|---|
| Standard Manuscript (default) | Times New Roman, 12 pt | Double | 1 inch | ½ inch | `#` |
| Reading Copy | Georgia, 11 pt | 1.5 | ¾ inch | ¼ inch | `* * *` |

Leave the separator empty for the preset default or type a custom mark.
Each chapter starts on a new page. The optional title page uses the title,
subtitle and author from Book Properties. A missing title falls back to the
vault name. Running headers and page numbers start on the first chapter.

Word paragraphs, headings, emphasis, lists, quotes and web or email links
remain editable. Wikilinks become their caption or target. Local links and
images contribute their visible text or alt text only. Raw HTML is omitted.
If the reader lacks a preset font, their application may substitute another
font and change line breaks and pagination. Review the exported copy before
sharing it, especially if your manuscript uses custom Markdown or HTML.

For example, `[[Nolan Voss|Nolan]]` prints as “Nolan”. A beat spanning
two chapters and its plot thread stay in the vault. Any planning notes
typed as ordinary paragraphs will still appear in the Word document.
Before sharing, check the first page of each chapter and follow any links
to make sure their destinations are suitable for readers.

### Link Story Bible entries in beats and scenes

In a vault, type `[[` or `@` in a story beat or scene break to search by name
or alias. Use ↑ and ↓ to select a result and Enter to insert the wikilink.
As in the manuscript, `@` offers matching aliases and `[[` defaults to the
canonical name. Escape dismisses suggestions without closing the form.

**Characters** and **POV** suggest characters. **Location** suggests places.
**Label**, **Details** and **Scene goal** search all Story Bible entries.
For a new name, choose **Create** and confirm the sheet type. The new sheet
stays in the vault even if you cancel the beat or scene.

### Track beats and notes

Use `/beat` to plan a story event or `/note` to leave an editorial reminder.
Add details across multiple lines and separate tags with commas. Beats can
include characters and a location. Notes can have a priority. Use a wikilink
such as `[[Elena]]` to reference a Story Bible sheet.

Open **Annotations** in the chapter’s right sidebar. Search by text or tag,
filter by type or status, and select a title to jump to its place in the
manuscript. Select a matching sheet name to open it. Use the pencil to edit,
× to remove, or the status menu to update progress. Written and revised
beats count toward completion. Dropped beats are excluded. Open and
in-progress notes count as unresolved.

Click an expanded marker’s text to edit it. The arrow on a structured
annotation hides its details first. Click again to move it to the margin.
Simple entries go straight to the margin. Select the diamond (beat) or
pencil (note) to expand it again. This changes only the current view.

Beat, note and scene details stay in the Markdown file as comments.
Focus mode and printing hide them, and they do not add to the word count.

## Story Timeline

In a vault, use the three panel buttons at the top right to toggle the file
explorer, Story Timeline, and document properties, from left to right. You can also toggle
the timeline from the **Story Timeline** icon in the compact left sidebar.
Each column is a chapter
in Explorer order, including chapters you haven’t written yet. Select a
chapter heading to open it.

### Move the timeline to another display

Select **Detach** in the timeline toolbar and drag the new window to another
display. Select **Redock** or close that window to return the timeline to the
editor. Zoom, collapsed rows and the active chapter carry over.

The detached window shows saved chapters. Select a chapter heading or beat to
navigate in the main editor, including when the chapter is open in the other
split pane. Timeline edits go through the main window. Closing or switching
vaults closes the detached window.

### Track character and place mentions

Collapse **Plot threads**, **Characters**, or **Places** independently.
Character and place rows show saved chapter mentions, including aliases,
using the colors from Properties. A solid circle counts explicit links and a
hollow circle counts detected names. Hover over a marker for scene counts.
A character can be mentioned without being present in the scene.

Turn on **Appearance heatmap** above the character rows to compare chapters.
Each row keeps its Properties color. Deeper shading means more linked and
detected mentions combined. The same scale applies to every row. Blank
cells mean zero mentions.

**Auto** sets the darkest shade at the 90th percentile of nonempty cells,
with a minimum of five mentions. Move **Sensitivity** toward **High** to
highlight smaller counts or **Low** to distinguish busier chapters.
The legend updates as you drag. Threadmark remembers the manual setting
on this device for each vault folder. Select **Auto** to reset it.

Turn it off to give all nonempty cells the same shading.

### Customize milestone markers

Choose **Milestone markers** in the timeline toolbar. By default, ● marks
an introduction, ■ development, ◆ a turning point, ★ a climax, and ○ a
resolution. Choose a different shape or **None** for any milestone, then
save. These preferences apply to all vaults on this device. Beats without
a milestone show only their label.

### Plot a beat across chapters

1. Choose **+ Thread**, name it *The missing prince*, and choose a theme
   swatch or **Custom** color. The timeline adjusts marker contrast for
   the current theme while keeping the saved color unchanged.
   Use **+ Add beat** for each new beat, choose its chapter and milestone,
   or use **Link existing beat**. Click a thread name to reopen its beat list.
   Select a beat’s label to open the same **Story Beat** dialog you use in
   the manuscript. Choose **Save beat** to return to the list, where you can
   change milestones. **×** unlinks a beat without deleting it from the
   manuscript. Save the thread to apply all changes together. Use the arrow
   beside its name to collapse or expand the timeline rows.
   You can also save an empty thread.
2. Choose **＋** in an empty chapter cell on the thread row. Enter *Elena
   finds the letters* as the beat label. Choose *The missing prince* under
   **Thread** and **Turning point** under **Milestone**, then save. The beat goes at
   the end of that chapter. You can also double-click an empty cell beside
   an existing beat.
3. Select the bar to jump to the beat in the manuscript. Click the beat in
   the manuscript, its pencil in the timeline, or its milestone to open
   **Story Beat**. You can edit the thread and milestone alongside the label,
   status, details, characters, location and tags.

To place a beat while writing, use **+ Beat** or type `/beat` in the editor.
You can leave beats unassigned. Before you create a thread, the **New beat**
row lets you add a beat to any chapter.

### Share a beat between threads

Create a second thread called *The romance*. Open *Elena finds the letters*
in **Story Beat** and choose **+ Add thread**. Select *The romance* in the
new row and choose **Climax**. Save the beat. The same event is now a turning
point in the mystery and the climax of the romance.

The beat details are shared. Each thread has its own milestone. Change the
**Thread** dropdown to move a beat from one thread to another. Choose
**No milestone** to keep the link without classifying it. Choose **Unassigned**
or remove a row with **×** to unlink the beat from that thread. The beat
stays in your manuscript.

### Adjust the timeline

- Use **−** and **+** to zoom, **Fit manuscript** to see the whole draft,
  or the percentage to return to 100%. Drag the timeline’s top edge to resize it,
  or focus the edge and use the Up and Down arrow keys.
- **Undo timeline edit** reverses the most recent timeline change while
  the saved files still match. Save a Git revision before larger changes.
- Beats live in chapter comments. Thread memberships live in Markdown files
  under `Plot Threads/`. Both stay out of manuscript exports. After editing
  these files with the CLI, choose **Reload** to refresh the timeline.

## Check the local index

With a vault open, select **DB Ready**, **Indexing…** or **DB Error** in
the footer. The panel shows the SQLite file size, chapter and entity counts,
last successful sync and any errors. **Rebuild Index** reads the saved
Markdown files and replaces the disposable index. Save pending edits first
if you want them included. Fix any reported invalid files before rebuilding.

## Manage chapters and scenes

Choose **+ New** beside **Chapters** to create a chapter. Expand a chapter
to see its scenes or choose **+ Add scene** to append one. Right-click a
chapter or scene, or select **•••** beside its name, to insert above or
below, duplicate, rename or delete it. Choose **Edit scene details** to
name a scene, including the opening scene. Unnamed scenes show their number.

Explorer, the command palette and triple Enter all append a draft after
the last chapter. Explorer lets you supply a title. The other shortcuts
assign a numbered title that you can edit above the prose. Appending keeps
positions reserved for chapters in Trash, so numbering can skip a number.

Duplicating a chapter copies its prose and
properties into a new file with a separate ID. Renaming changes the title
in its frontmatter and keeps the filename. Inserting a chapter updates
positions as needed. Scene copies include their beats and editorial notes.

Threadmark saves pending edits before a browser operation. **Delete…**
shows word and annotation counts. Choose **Move to Trash** to confirm.
Use **Chapters → Manuscript Trash → Restore** to recover a chapter or scene.
Restore the chapter first if both were removed. If you edited the chapter
after deleting a scene, the scene returns at its former number or at the
end if there are fewer scenes. Otherwise the original chapter body returns.
Trash and recovery copies stay in this vault and are excluded from Git revisions.
Plot threads retain their links during deletion. Restoring the original
chapter or scene reconnects its beats. Use **Missing beat → Review** in the
timeline to unlink a beat you no longer plan to restore.

Removing a beat in **Annotations** leaves the prose intact. Unlink a shared
beat in Story Timeline before removing it.

## Organize the manuscript

Drag chapters and scenes directly in **Explorer**. Drop on the upper or
lower half of a row to insert before or after it. Drop a scene on a chapter
title to append it.

In **Story Timeline**, drag a chapter heading onto the left or right half
of another heading to change the manuscript order in both views. Drag a
plot thread title above or below another thread to move its entire group.
Threadmark remembers this display order for each vault on this device.

While dragging a beat, the highlighted cell in its row shows the destination
chapter. Drop onto another beat to place it before or
after that beat. Drop on a chapter heading or an empty cell to append to
the chapter’s last scene. Thread memberships stay with the beat.

For acts, keyboard moves or undo, open **Explorer → Chapters → Organize**.
Drag an item above or below a sibling, or onto its new parent to append.
For keyboard access, choose
**Move…**, pick a destination and select **Move**. Right-clicking the item
opens the same controls. Changes save immediately. **Undo** restores the
latest operation while the saved manuscript still matches.

Moving a beat takes its prose and notes up to the next beat, scene or
chapter boundary. Prose before the first beat stays with the scene.
Moving a scene takes all its beats. Empty chapters remain available.
When prose moves between chapters, Threadmark adds confirmed character and
place links to the destination. The original chapter keeps its property
entries so you can decide whether they still belong in your plan.

Choose **+ Act** to create an optional group, then move chapters into it.
Unassigned chapters appear first. Move an act to reorder its chapters as
a group. Act titles are for planning and do not appear in exports.

## Navigate scenes

Each chapter holds its prose beneath optional YAML frontmatter. Press Enter
twice or use **Insert scene break** to start the next scene. Threadmark
writes a standalone `---` surrounded by blank lines. The explorer lists
scenes under the open chapter. Selecting a scene moves the caret without
saving or opening another file. Beat markers appear inline and do not add to the word count.

1. Click the three stars at a scene break to edit the scene that follows.
2. Fill in **Title**, **Scene goal**, **POV** (point of view), or **Location**.
   For example, give Mara a deadline for reaching the church.

   ![Scene details showing Mara Vale’s goal of reaching the church before the tide turns in Greyhaven](./screenshots/scene-details.webp)

3. Choose **Save scene** to keep the details hidden behind the stars.
   To remove the details without deleting the break, clear all four fields
   and save. Press Escape to cancel.

## Book properties

Open a vault and choose **Manuscript → Book Properties…**, click the sliders beside
the vault name, or search for **Book Properties** in the command palette.

- **General** holds the title, subtitle, author, language, genre, series,
  book number and synopsis. The vault name and system language appear as
  hints when those fields are blank. Changing the title leaves the folder
  and vault name alone.
- **Writing Goals** shows the chapter word total and estimated reading time.
  Set a target word count, a reading duration, or both. Clear all three time
  fields to remove the duration. Leave reading speed blank to use 240 words
  per minute across the vault.

**Save** writes both tabs to `book.yaml` in the vault root, creating it if
needed. Custom fields are retained, though YAML formatting can change.
**Cancel** or Escape discards pending edits. If another editor changes the
file, copy any pending edits before closing and reopening Book Properties.
Files with explicit YAML tags must be edited externally.

## Chapter Health

Open **Document properties → Properties** and expand **Chapter Health**.
The count shows completed checks out of the checks you selected. Click a
missing value or unresolved name to focus its property. The checklist updates
as you edit. Reviewing it leaves the chapter unchanged.

By default Threadmark checks for an explicit title, status and summary, and
checks each declared POV and character against Story Bible names and aliases.
Several missing or ambiguous names count as one incomplete link check.
A chapter with no declared characters passes that check. Select **Characters**
or **Point of view** separately to require a value. A missing sheet is
a reminder and the wikilink remains valid.

Under **Settings → Chapter Health**, expand **Choose checks** to include or
exclude each field. Selecting **Position** also shows the chapter order field
in Properties. A writing goal counts when a word or reading time target is set.
With no checks selected the panel shows no score. Turn off **Enable Chapter
Health** to stop checks and hide the panel while retaining your choices.
Choose **Application** to set defaults for all projects or **Current Vault** to
override the enabled switch or list of checks independently. **Use application
settings** clears the vault overrides. Proofreading has the same scope selector.
The [CLI](CLI.md#chapter-health) uses the same files. Only the configuration is saved.
Threadmark recalculates the report as you write.

Use **Settings → General** to open either [settings file](SCHEMA.md#settings-files).
The desktop reloads changes on focus and every few seconds. If a file is invalid,
the last working values stay active until you correct it.

## Document properties

Open a chapter or Story Bible sheet and choose the right sidebar icon
or **View → Toggle Document Properties**. Edit chapter details, writing
goals and tags in the right sidebar. Choose a word or reading time target. Switching units converts the goal
using the vault reading speed. Press Enter or type a comma to add a character,
place or tag. Use `\,` for a comma inside a name. Click the name on a pill
to choose its color or click × to remove that item from this file. Colors
follow the theme and are remembered on this device across vaults. Aliases
still take one entry per line.

Under **Story details**, confirmed Story Bible links automatically fill
**Characters** and **Places**. For example, `[[Ada Lovelace|Ada]]` adds
`[[Ada Lovelace]]` once, even if you link Ada several times. Plain mentions
and unresolved suggestions do not add entries. **Location** stays available
for your choice of main setting.

A lock replaces × while a link exists in the prose, a beat, a scene break,
POV, Location or Summary. Remove the last link to make a saved entry removable.
You can still add and remove other names by hand. Existing chapters show
linked entries when opened and write them to YAML on the next edit and
autosave or when you press **Cmd/Ctrl+S**.

New chapters start in **draft**. Choose outline, draft, revising, edited or
final under **Status**, or type a stage of your own. Search for
`status:revising` to find chapters in that stage. Clear the field to remove it.

Both chapters and Story Bible sheets have a **Summary**. On a sheet,
**First appearance** shows the earliest indexed chapter in manuscript order
when available. Type a chapter link to override it or clear the field to
return to the suggestion.

Open **Custom properties → Add property** to add a named value. Choose
Text, Number, Boolean, Date, Wikilink or List (one item per line).
**Select** suggests existing text values for that name across the vault.
Select values and dates reopen as plain text. Choose **Apply** to include
the change in the next document save. Use **Edit → Remove** to delete a
custom property. Edit nested mappings, mixed lists and anchored values
in the Markdown file.

Open **Beats** for a numbered list in manuscript order. Click a title to
jump to the marker, the pencil to edit it, or × to remove it.
**Add beat** inserts at the current paragraph, or just after it if it contains prose.
You can also type `/beat` on a blank line. Drag beats in **Story Timeline** to move them with prose.
These edits belong to the manuscript and support Undo. Older YAML beats are preserved in the file.

**Reset properties** drops pending metadata edits and keeps your prose edits.
Closing the sidebar retains changes. Autosave, Cmd+S or Ctrl+S, or switching files
saves prose and properties together. Editing properties may reformat YAML. Prose-only edits
keep the original frontmatter formatting.

## Save a revision

1. Press **Cmd/Ctrl+Shift+P**, type `revision`, and choose **Save revision**.
   You can also use **History → Save revision**.

   ![Command palette with Save revision selected after searching for revision](./screenshots/command-palette.webp)

2. Threadmark saves pending file and property edits. If the vault has no Git
   repository, choose **Start local history** to initialize one. Review the
   list of new, edited, and removed files.
3. Enter a **Revision name** you’ll recognize later. Use **What changed?**
   to record why you made the edit.

   ![An edited chapter with the revision name Revise the opening and a note about the ink on the chart](./screenshots/save-revision.webp)

4. Choose **Save revision** to create one local Git commit on the current
   branch. The name becomes its subject and the description becomes its
   message body.

Threadmark uses your Git identity, falling back to
`Threadmark Writer <writer@threadmark.local>` if unavailable.

The desktop revision includes Markdown files directly under `Chapters/`,
`StoryBible/Characters/`, `StoryBible/Places/`, and `StoryBible/Items/`, plus `book.yaml`,
`.threadmark/config.json` and saved Story Bible templates.
It excludes the cache and unrelated files. No push occurs.
Finish staged or conflicting changes in Git before saving a revision.
Use **Refresh** if files changed while you were writing the description.

## Browse the whole vault and mark milestones

Open **History → Whole vault** even if no chapter is open. Revisions appear
newest first along the current branch’s first-parent history. Expand a revision
to see its note and changed manuscript files. Choose a file to review the
changes from the preceding revision in a read-only window. Green lines with
a plus were added and red lines with a minus were removed. **Done** returns
to your draft. **Load older revisions** continues the timeline.

To remember a draft you shared, expand its revision and choose **Mark as
milestone**. In **This file**, use the **•••** button beside a revision.
Enter a name such as *Beta Copy* and choose **Create milestone**. Look for
the diamond and named badge, or check **Milestones only** to filter the
entire history in the selected scope. Clear the checkbox to show all entries.
File history includes revisions that changed the current path. Use **Whole
vault** to find tags on revisions that changed other files.

Threadmark creates a local annotated Git tag such as `milestone/Beta-Copy`
and stores the original name in the tag message. Existing Git tags also
appear. Creating a milestone never moves a tag or publishes anything.

In **Explorer**, a plus marks a new file and a dot marks a modified file
on disk since the last revision. **Saved** in the footer means your edits
are on disk. The markers remain until you save a revision or undo the
changes. **Whole vault** counts removed files too. Choose **Review changes
and save revision** to inspect the list before committing.

## Review a manuscript against Git

1. Open a chapter and choose **History → This file** in the left sidebar.

   ![The History tab listing three saved revisions of the open chapter](./screenshots/history.webp)

2. Select a revision to compare it with your current text, including unsaved
   edits. In this example, the old word *path* appears in red strikethrough
   and its replacement *bridge* appears in green.

   ![Review changes showing path replaced by bridge and the Keep and Revert buttons](./screenshots/compare.webp)

You can also choose **History → Review changes** or search for **diff**
in the command palette. The list follows first-parent history at the current
path and collapses consecutive identical file versions.

Use **Previous** and **Next** to inspect each change. **Keep** leaves
the working text intact. **Revert** marks a change for restoration from Git.
Apply the selected reverts as one undoable edit, or press Escape to cancel.
Unmarked changes stay as written. The usual save behavior preserves the
current YAML header. Review never checks out, stages or commits files.

## Check characters and places

By default, Threadmark analyzes the open chapter after one second of idle time.
The NER indicator in the status bar follows the active chapter even with
the sidebar hidden. **Pending** means Threadmark is waiting for a pause,
**Analyzing…** means a scan is running, and **Ready** means results are current.
Hover for the last scan’s engine or error details. Click the indicator to open
**Entities**.

![The Entities panel showing character and place mentions beside the chapter](./screenshots/entities.webp)

To scan immediately, choose **Refresh** in Entities, **Analyze chapter** in
manual mode, or **Writing → Analyze Chapter**. This manual scan uses the current editor prose, including unsaved
changes, without sending YAML or Markdown formatting to the extractor.
Results group known names and aliases from the Story Bible and list new
discoveries with mention counts. Editing marks the previous results as
outdated. Analysis leaves the manuscript and links unchanged.

To change the delay, open **Settings → Advanced → Entity recognition (NER)**
and set **Live chapter analysis** to 0.5, 1 or 2 seconds of idle time.
Threadmark scans chapter paragraphs locally, reuses unchanged results and
keeps each split pane independent. This preference applies on this device.
Choose **Manual only** to turn off background analysis.

### Install GLiNER

The dictionary is always available. Choose **Entities → ⚙ → Download GLiNER** to add local inference. This downloads the
[quantized GLiNER Small v2.1 model and tokenizer](https://huggingface.co/onnx-community/gliner_small-v2.1/tree/8142fb00740ccea973e64b1272949ff48653df5e)
(about 192 MB) into the application's local data folder under `models/`.
Both files are verified against pinned SHA-256 hashes. No manuscript data is
sent. In manual mode, run **Analyze chapter** again after installation. If the model fails,
the dictionary remains available and settings offer reinstallation.

See the [vault schema](https://christopherscottdenny.github.io/threadmark/schema/)
for chapter and Story Bible examples.

### Link a recognized name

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

### Customize Story Bible templates

Open a vault and choose **Settings → Story Bible → Story Bible templates**. You can also
choose **Edit templates** while creating a sheet. Your name and aliases
stay in the creation dialog.

1. Choose **Character**, **Place** or **Item**. Each type has a separate
   template for this vault.
2. Edit the Markdown body. For example, add `## Who owns {{name}}?` to
   the item template. When you create Silver Compass, the heading becomes
   **Who owns Silver Compass?** Threadmark supplies the title, type and
   aliases in the YAML header.
3. Choose **Preview** to see the result with a sample name or the name
   you entered. Switch types to edit more than one template.
4. Choose **Save templates**. The changes apply to new sheets only.
   Existing sheets stay as written.

Save an empty template to start with a blank body. Choose **Restore default**
and save to bring back the built-in sections for the selected type.

### Create and link an item

Type `[[Silver Compass` in the editor, choose **Create “Silver Compass”**,
add any aliases, and choose **Create item**. For an existing unresolved
wikilink, right-click the link and choose **Create sheet…** and **Create item**.
Threadmark saves the sheet as `StoryBible/Items/Silver Compass.md`.

Use `/item` to find a saved item by name or alias and insert its wikilink.
The Story Bible lists items under **Items**. Only explicit wikilinks count
as item appearances. Adding a sheet leaves automatic prose detection unchanged.

### Manage sheets in the Story Bible browser

Open **Story Bible** in the explorer and choose **+ New** to create a
character, place or item. The **+** beside each group selects that type
for you. Enter the name and optional aliases. The new sheet opens with
your vault’s template, even if you have no chapters.

Right-click a sheet or choose **•••** to open it, open it beside the
current document or choose **Delete…**. Threadmark saves pending edits
and counts wikilinks using the name or aliases in chapter prose,
properties, beats, scene breaks and other sheets. A shared alias can
match more than one sheet. Plain mentions are excluded.

**Move to Trash** leaves your manuscript and wikilinks unchanged. The sheet
leaves search and suggestions. Links can become unresolved until you restore
it. Open **Story Bible → Trash** to restore a sheet to its original path.
If its filename, name or alias has been reused, resolve the conflict first.
Trash is local to the vault and excluded from revisions. **Delete permanently**
requires a separate confirmation and cannot be undone from Trash.

### Create a Story Bible sheet

In **Entities → Discoveries**, choose **Create sheet** to add a character
or place without inserting a link. If the results are outdated, analyze the
chapter again. You can also use the keyboard shortcut above to create and
link in one step.

Review the canonical name and enter optional aliases, one per line. For
example, use **Isle of Avalon** as the name and **Avalon** as an alias.
Choose **Create place** to save `StoryBible/Places/Isle of Avalon.md`.
The shortcut preserves the original wording as `[[Isle of Avalon|Avalon]]`.
The sidebar leaves the prose unchanged. Both actions save pending edits first.
Names and aliases must be distinct across sheets. An existing file is never
overwritten.

Open **Story Bible** in the file explorer and select a character to edit
their sheet. Edit the title above the thin line or in **Properties**. Both
change the sheet’s canonical name. Keep the previous name as an alias to
preserve existing wikilinks. Press Enter in the title to return to the text.
You can use headings to organize goals and relationships.

![Mara Vale’s Story Bible sheet with her goals and relationships](./screenshots/story-bible.webp)

### Wikilinks and backlinks

In a vault document, type `@` or `[[` and part of a name or alias.
Use ↑ and ↓ to highlight a result and Enter to insert it.

- Type `@Liz` to choose **Liz**, **Lizzie**, or **Elizabeth Montgomery**.
  Choosing **Liz** inserts `[[Elizabeth Montgomery|Liz]]` and displays **Liz**.
  If two characters share an alias, check the full name under each result.
- Type `[[Liz` to find **Elizabeth Montgomery** and insert
  `[[Elizabeth Montgomery]]` by default.
- Highlight a canonical name and press Tab or →, or click **›**, to browse
  all its aliases. Press ← to return to the search results.

To read an entry without replacing what you typed, click the open icon
beside the match or press Cmd+Enter (Ctrl+Enter on Windows and Linux).
Use Back to return.

If the name is new, choose **Create “Mira”** and select **Create character**,
**Create place**, or **Create item**. Threadmark saves pending edits, creates the Story Bible
sheet and inserts the link. Undo removes the link and keeps the sheet.
Choose **Link only** to skip sheet creation. With `@Mira`, the first
suggestion for an unknown name inserts just the link. Use `[[` for names
containing spaces. Escape dismisses suggestions without changing the text.

Open **Entities** in a chapter to see characters, places and other entries.
**This chapter** combines saved references with the latest chapter analysis.
Use **Entire vault** for saved occurrences across files. Filter by name or
alias, then expand a name to open its sheet or jump to a passage. A link
also listed as an appearance counts once. Properties links open the metadata
panel. If indexing fails, you can still edit and analyze the chapter.

Use **Link** beside a detected passage in the current chapter to link that
mention. In **Discoveries**, use **Ignore** to hide a suggestion for this
panel session. **Restore ignored** brings hidden suggestions back.

### Match a discovery to an existing sheet

Choose **Match to existing sheet** and search by name or alias. Select the
sheet, then pick a passage or all exact matches in this chapter. The panel
starts with the first unlinked mention. The keyboard shortcut starts with
the mention under the caret. Existing links and code are skipped.

For example, matching The Captain to Jonathan Blackwood inserts
`[[Jonathan Blackwood|The Captain]]`. Check **Save “The Captain” as an alias**
to recognize that wording in future scans throughout the vault. Undo reverses
the chapter links together. To remove a saved alias, edit the sheet properties.

The editor hides the brackets around complete wikilinks. A link such as
`[[Ada Lovelace#notes|Ada]]` displays as **Ada**. Place the caret inside the
name to reveal the source. Move it outside to hide the brackets again.
Dotted underlines distinguish characters, places, and organizations.
Focus Mode hides the underlines.

Hover over a reference to preview a matching Story Bible sheet. Use
Cmd-click on macOS or Ctrl-click elsewhere to open the sheet. Hold **Shift** too
to open it beside the current document (**Cmd+Shift+click** on macOS or
**Ctrl+Shift+click** on Windows and Linux). Click or
right-click a reference for icons beside **Bold** and **Italic**. Hover over
an icon to see its action. Choose **Open in Split View** to keep the
manuscript visible beside the linked sheet. **Remove link** keeps the visible
text.

Click an underlined name to link it or open its Story Bible sheet. For a
recognized alias, **Remove alias** asks for confirmation before removing it
from the sheet throughout the vault. The manuscript text stays unchanged.

If a reference has no sheet, choose **Create sheet…**, then **Create character**
or **Create place**. For example, `[[London#History|the city]]` creates a sheet
named London and keeps the original link intact.

## Writing preferences

Choose **View → Toggle Focus Mode** to hide the surrounding controls and
concentrate on the active pane. Beats, notes, scene labels, proofing marks
and the formatting toolbar stay hidden while you write. Press Esc to leave focus mode.

Choose a theme and typography under **Settings → Appearance**. Open
**Settings → Writing** to change the focus highlight or enable **Typewriter scrolling**. Press
**Cmd/Ctrl + Shift + T** to toggle this preference. Centering only runs in
Focus mode. You can scroll
away to review earlier paragraphs until you type or move the cursor again.

In the desktop app, open the left file explorer and choose an English
dialect under **Proofing**. Select **Off** to hide the underlines. Click an
underlined word to review suggestions. **Cmd/Ctrl + .** also opens suggestions
when the cursor is outside a recognized entity.
With a vault open, you can add unfamiliar words to its dictionary.

Under **Appearance → Theme**, choose **Crepe Light**, **Crepe Dark**, **Nord**, or **Nord Dark**.
The light/dark shortcut switches within the selected palette.
**Default** follows the desktop startup theme in `settings.toml` when configured,
or Crepe Light otherwise.

![The chapter editor and file explorer in Nord Dark](./screenshots/dark.webp)

## Configure entity recognition

In the desktop app, open **Settings → Advanced → Entity recognition (NER)**.
Choose **Dictionary only** for Story Bible names, aliases and capitalized
phrases, or **GLiNER + dictionary** for additional offline model predictions.
Download the managed model once or provide your own compatible ONNX model
and tokenizer under **Model and runtime paths**. Use only trusted native
runtime libraries and restart after changing the library path.

Enter comma-separated labels and a minimum confidence from 0 to 1.
**Save NER settings** updates the user-level `settings.toml` shared with the
CLI. Run chapter analysis again to see the effects. Until you configure
entity extraction, the desktop app uses the managed model when installed.

### Manage Story Bible names

Expand **Story Bible** in the explorer and search by name or alias. Open a
sheet and edit **Title** and **Aliases** in Properties. Enter one alias per
line. A warning identifies other sheets that use the same name. Shared
aliases are allowed but may require disambiguation. When changing a title,
keep the previous title as an alias to preserve references. Saving updates
recognition without renaming the Markdown file or rewriting chapters.

### Navigate saved appearances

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
