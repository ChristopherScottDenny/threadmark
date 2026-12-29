---
title: Uninstall Threadmark
description: Remove the desktop app on macOS, Windows, or Linux and keep your writing.
---

Save your work and quit Threadmark. Your chapters, Story Bible, and revision
history live in your project folder (vault). Keep that folder, including its
hidden files, and back it up before removing anything.

## macOS

In Finder, open **Applications** and drag **Threadmark** to the Trash.
If you kept the downloaded disk image or ZIP file, you can delete it too.

## Windows

Open **Settings → Apps → Installed apps** (**Apps & features** on Windows 10).
Find **Threadmark**, open its **…** menu or select the app, then choose
**Uninstall** and follow the prompts. Leave any option to remove app data
unchecked if you plan to reinstall.

## Linux

- **AppImage** — Delete the Threadmark AppImage file and any desktop shortcut
  you created for it.
- **Debian or Ubuntu package** — Open your software manager, find Threadmark
  in the list of installed applications, and choose **Remove**.

## Optional cleanup

You can keep your settings and downloaded GLiNER model for a future install.
To reclaim disk space, delete only the downloaded model folder inside
`models`. To reset your saved preferences, delete only `settings.toml`.
Check the default locations below for files left after uninstalling.

| System | Settings file | Downloaded models |
| --- | --- | --- |
| macOS | `~/Library/Application Support/Threadmark/settings.toml` | `~/Library/Application Support/com.christopherscottdenny.threadmark/models/` |
| Windows | `%APPDATA%\Threadmark\settings.toml` | `%LOCALAPPDATA%\com.christopherscottdenny.threadmark\models\` |
| Linux | `~/.config/Threadmark/settings.toml` | `~/.local/share/com.christopherscottdenny.threadmark/models/` |

On macOS, use **Go → Go to Folder** in Finder to open a folder by path.
On Windows, paste the folder path into the File Explorer address bar.

To start writing again, [reinstall Threadmark](/threadmark/#download-threadmark)
and open your existing project folder.
