---
title: Compare drafts
---

## Review a manuscript against Git

1. Open a chapter and choose **History → This file** in the left sidebar.

   ![This file history showing two revisions and the First draft milestone](../screenshots/history.webp)

2. Select a revision to compare it with your current text, including unsaved
   edits. In this example, the old word *path* appears in red strikethrough
   and its replacement *bridge* appears in green.

   ![Review changes showing path replaced by bridge and the Keep and Revert buttons](../screenshots/compare.webp)

You can also choose **History → Review changes** or search for **diff**
in the command palette. The list follows first-parent history at the current
path and collapses consecutive identical file versions.

Use **Previous** and **Next** to inspect each change. **Keep** leaves
the working text intact. **Revert** marks a change for restoration from Git.
Apply the selected reverts as one undoable edit, or press Escape to cancel.
Unmarked changes stay as written. The usual save behavior preserves the
current YAML header. Review never checks out, stages or commits files.
