---
title: Chapters and scenes
---

## Manage chapters and scenes

Choose **+ New** beside **Chapters** to create a chapter. Expand a chapter
to see its scenes or choose **+ Add scene** to append one. Right-click a
chapter or scene, or focus its name and press **Shift+F10**, to insert above or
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
You can also choose **Manuscript → Organize manuscript**. To start with
a new act, choose **Manuscript → Add act** and enter its title.

![Organize manuscript showing chapters and scenes grouped into Low water and The crossing](../screenshots/organizer.webp)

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

   ![Scene details showing Mara Vale’s goal of reaching the church before the tide turns in Greyhaven](../screenshots/scene-details.webp)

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
