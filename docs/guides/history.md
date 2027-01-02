---
title: Revision history
---

## Check history and progress

Choose **History** beside **Explorer** and **Search** in the left sidebar to
switch between **This file** and **Whole vault**. The clock icon opens History when the
sidebar is collapsed. **Save Revision** opens the vault-wide revision dialog.
You can also click **Saved** in the footer to see the file’s revisions.
Choose a revision to compare it with the current text. Autosaving a file
does not create a Git revision.

## Save a revision

1. Press **Cmd/Ctrl+Shift+P**, type `revision`, and choose **Save revision**.
   You can also use **History → Save revision**.

   ![Command palette with Save revision selected after searching for revision](../screenshots/command-palette.webp)

2. Threadmark saves pending file and property edits. If the vault has no Git
   repository, choose **Start local history** to initialize one. Review the
   list of new, edited, and removed files.
3. Enter a **Revision name** you’ll recognize later. Use **What changed?**
   to record why you made the edit.

   ![An edited chapter with the revision name Revise the opening and a note about the ink on the chart](../screenshots/save-revision.webp)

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
milestone**. In **This file**, right-click a revision or press **Shift+F10** on it and choose **Mark as milestone**.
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
