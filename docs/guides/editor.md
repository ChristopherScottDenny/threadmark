---
title: The editor
---

## Write and save

Vault files and property changes save automatically after one second without
edits by default. Change the delay in **Settings → General**. Press **Cmd+S** on macOS or **Ctrl+S** elsewhere to save immediately.
Switching files also saves pending edits.

Choose **Quit** from the Threadmark menu on macOS or **File** on Windows
and Linux. You can also press **Cmd+Q** or **Ctrl+Q**. Threadmark waits for
pending edits in both panes to save before closing. If a save fails, the
window stays open. Check the error in the footer, correct the problem and
press **Cmd/Ctrl+S**. Wait for **Saved** before quitting again. Autosave
resumes after a successful save.

Use **Toggle file explorer** to hide the chapter list while you write.
Select it again to bring the list back.

![A chapter with the file explorer tucked away](../screenshots/writing.webp)

## Edit two files at once

To keep a character’s notes beside your draft, open a chapter in a vault
that already has a character sheet.

1. Press **Cmd/Ctrl+P** to open **Quick Open**. Choose **Characters** and type
   part of the name. In this example, typing `Mara` finds Mara Vale.

   ![Quick Open filtered to Characters with Mara Vale highlighted](../screenshots/quick-open.webp)

2. Highlight the sheet with ↑ or ↓ and press **Shift+Enter**. The chapter
   stays open beside the character sheet. Pressing Enter alone replaces
   the active file.

   ![The chapter on the left and Mara Vale’s notes on the right](../screenshots/split.webp)

You can also choose **Split view** in the toolbar or command palette, or
**View → Split view**, then pick a second file from the same vault.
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
While the reference has focus, formatting, list commands, beat insertion
and undo are unavailable. Click back in the writing pane to use them.
Close the writing pane to continue editing the reference file.

With two editable files, click in either pane to make it active. The explorer, properties, word count,
and revision history follow that pane. Formatting, lists and undo apply only to
the active editor. Opening a third file replaces the
active file. Choosing a file already on screen focuses its pane.

Autosave and **Save file** cover both files. To return to one editor, click in
the file you want to keep open and choose **Close other pane**.
