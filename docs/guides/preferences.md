---
title: Writing preferences
---

## Startup and saving

In **Settings → General**, choose whether to reopen your last vault. The
welcome screen and vault switcher share this setting. Autosave runs after
one second without edits by default. Choose a delay from 0.5 to 10 seconds
or press **Cmd/Ctrl + S** to save immediately.

Threadmark remembers the main window’s size and position, both sidebar
states and the explorer width. Turn off either layout preference to start
with the corresponding defaults. These choices stay on this device.

## Writing and appearance

Choose **View → Toggle Focus Mode** to hide the surrounding controls and
concentrate on the active pane. Beats, notes, scene labels, proofing marks
and the formatting toolbar stay hidden while you write. Press Esc to leave focus mode.

Choose a theme and typography under **Settings → Appearance**. Open
**Settings → Writing** to change the focus highlight or enable **Typewriter scrolling**. Press
**Cmd/Ctrl + Shift + T** to toggle this preference. Centering only runs in
Focus mode. You can scroll
away to review earlier paragraphs until you type or move the cursor again.

Under **Writing**, enable smart quotes and apostrophes, em dashes for
`--` in prose, or ellipses for `...` individually. These options start off
and apply as you type. **Show formatting marks** displays dots for spaces
and ¶ at paragraph ends. These marks stay out of saved and exported text.

**Appearance → Interface zoom** scales the whole interface from 80% to 150%.
Use the font size control to change only the writing font. Hide the word
count or estimated reading time independently. When word count is hidden,
select **Writing summary** in the footer to see your goals.

![Writing settings for focus, typewriter scrolling and smart punctuation](../screenshots/settings.webp)

## Proofreading

In the desktop app, open the left file explorer and choose an English
dialect under **Proofing**. Select **Off** to hide the underlines. Click an
underlined word to review suggestions. **Cmd/Ctrl + .** also opens suggestions
when the cursor is outside a recognized entity.
Choose **Add to Vault Dictionary** for a word used in one project or
**Add to Personal Dictionary** to accept it across vaults on this device.
Manage personal words under **Settings → Proofreading → Application**.
By default, spelling checks also accept names and aliases from the open
vault’s Story Bible. Clear **Ignore Story Bible names and aliases** to
include those names in spelling checks.

## Themes

Under **Appearance → Theme**, choose **Crepe Light**, **Crepe Dark**, **Nord**, or **Nord Dark**.
The light/dark shortcut switches within the selected palette.
**Default** follows the desktop startup theme in `settings.toml` when configured,
or Crepe Light otherwise.

![The chapter editor and file explorer in Nord Dark](../screenshots/dark.webp)

## About Threadmark

Choose **Threadmark → About Threadmark** on macOS or **Help → About Threadmark**
on Windows and Linux. You can also search for `version` in the command palette.

Use **Copy build details** when reporting a problem. This includes the version,
UTC build date, build profile, platform, core version and revision, and Tauri
version. It excludes your manuscript and vault path.

Under **Licenses and notices**, select a component to read its license offline.
The full dependency reports are included in packaged desktop releases.
