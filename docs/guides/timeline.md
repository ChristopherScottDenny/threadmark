---
title: Story Timeline
---

In a vault, use the three panel buttons at the top right to toggle the file
explorer, Story Timeline, and document properties, from left to right. You can also toggle
the timeline from the **Story Timeline** icon in the compact left sidebar.
Each column is a chapter
in Explorer order, including chapters you haven’t written yet. Select a
chapter heading to open it.

![Two plot threads across six chapters, with Eight strokes introducing the mystery and The last signal marking its climax](../screenshots/timeline.webp)

## Move the timeline to another display

Select **Detach** in the timeline toolbar and drag the new window to another
display. Select **Redock** or close that window to return the timeline to the
editor. Zoom, collapsed rows and the active chapter carry over.

The detached window shows saved chapters. Select a chapter heading or beat to
navigate in the main editor, including when the chapter is open in the other
split pane. Timeline edits go through the main window. Closing or switching
vaults closes the detached window.

## Track character and place mentions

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

## Customize milestone markers

Open **Settings → Story Timeline** or select the gear in the timeline
toolbar. In a detached timeline, the gear opens Settings in the main window.

Under **Milestone markers**, ● marks
an introduction, ■ development, ◆ a turning point, ★ a climax, and ○ a
resolution. Choose a different shape or **None** for any milestone.
Changes apply immediately to all vaults on this device. Beats without
a milestone show only their label.

## Adjust the timeline

By default, Threadmark remembers zoom, panel height and collapsed sections
for each vault on this device. In **Settings → Story Timeline**, you can
choose **100%** or **Fit manuscript** as the default zoom and turn off
remembering height or collapsed sections. These choices take effect when
you reopen the vault.

- Use **−** and **+** to zoom, **Fit manuscript** to see the whole draft,
  or the percentage to return to 100%. Drag the timeline’s top edge to resize it,
  or focus the edge and use the Up and Down arrow keys.
- **Undo timeline edit** reverses the most recent timeline change while
  the saved files still match. Save a Git revision before larger changes.
- Beats live in chapter comments. Thread memberships live in Markdown files
  under `Plot Threads/`. Both stay out of manuscript exports. After editing
  these files with the CLI, choose **Reload** to refresh the timeline.
