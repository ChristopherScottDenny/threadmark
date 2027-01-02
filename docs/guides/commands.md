---
title: Formatting and commands
---

## Find a command

The sidebars start as icon strips. Click a tool to expand its panel.
The explorer remembers your last layout.

- **Help → Writer’s Guide** opens this guide offline. You can also search for `documentation` in the
  command palette. Search the guide by keyword and select a topic to read it.
- Choose **Help → Release Notes** or search for `changelog` in the command palette to read the
  changes included with your copy of Threadmark offline. You can do this before opening a vault.
- **Help → Subscribe to Release Emails** opens Buttondown in your browser. Sign up there to receive stable release announcements.
- **Help → Support Threadmark** opens Ko-fi in your browser. You can also search for `donate` in the command palette.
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
- Choose **Manuscript → Add act** to open the organizer with the act title ready to edit.
- Select paragraphs and choose **Format → Bulleted list** or **Numbered list**.
- Use **View → Zoom in**, **Zoom out** or **Reset zoom** to change the whole interface.
  The shortcuts are **Cmd/Ctrl+=**, **Cmd/Ctrl+-** and **Cmd/Ctrl+0**.
- Right-click a recent vault, chapter, scene, Story Bible sheet or revision to see its actions.
  With the item focused, press **Shift+F10** or the **Menu** key. Press Esc to dismiss.
- **Help → Show keyboard shortcuts** lists shortcuts for the current document.

Use Cmd on macOS and Ctrl on Windows and Linux.

| Action | Shortcut |
| --- | --- |
| Search commands | Cmd/Ctrl+Shift+P |
| Open a vault | Cmd/Ctrl+O |
| Open Settings | Cmd/Ctrl+, |
| Open actions for the focused item | Shift+F10 or Menu |
| Zoom in / out / reset | Cmd/Ctrl+= / Cmd/Ctrl+- / Cmd/Ctrl+0 |
| Save pending edits and quit | Cmd/Ctrl+Q |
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
