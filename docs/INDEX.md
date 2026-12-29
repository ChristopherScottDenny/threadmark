---
title: Welcome to Threadmark
description: Get started writing novels with Threadmark, a local-first Markdown writing studio.
template: splash
hero:
  title: Threadmark
  tagline: Write your novel scene by scene. Keep your chapters, Story Bible, and revision history on your computer, with your writing in plain Markdown.
---

## Download Threadmark

<a class="download-button" href="https://github.com/ChristopherScottDenny/threadmark/releases">Download Threadmark on GitHub</a>

Open **Assets** under the newest release. Choose a file starting with
`Threadmark-v` and ending with the text for your computer.

| Computer | Installer filename ending | Alternative |
| --- | --- | --- |
| Mac with Apple silicon (M series) | `aarch64-apple-darwin.dmg` | `.app.zip` for Apple silicon |
| Mac with Intel processor | `x86_64-apple-darwin.dmg` | `.app.zip` for Intel |
| Windows (x64) | `x86_64-pc-windows-msvc-setup.exe` | `.msi` |
| Linux (x64) | `x86_64-unknown-linux-gnu.AppImage` | `.deb` for Debian or Ubuntu |

If no releases are listed, installers haven’t been published yet.
The [developer guide](https://github.com/ChristopherScottDenny/threadmark/blob/develop/docs/DEVELOPMENT.md#run-locally)
explains how to run Threadmark from source.

[macOS instructions](#install-threadmark-on-macos) · [Windows instructions](#install-threadmark-on-windows)

### Install Threadmark on macOS

Open the `.dmg` and drag **Threadmark** into **Applications**. If you downloaded
the `.app.zip`, unzip it first and move **Threadmark** into **Applications**.

Open **Threadmark** from **Applications**. On first launch, macOS may block
Threadmark because Apple can’t verify the developer or check the app for malware.
If you trust the copy you downloaded from Threadmark’s GitHub releases, you
can approve it on this Mac.

If macOS says the app is damaged or will harm your Mac, stop and follow
[Apple’s guidance on security alerts](https://support.apple.com/en-us/102445).

1. If you see **“Threadmark.app” Not Opened**, click **Done**.

   ![macOS could not verify Threadmark. Done is below Move to Trash.](./screenshots/macos-blocked.webp)

2. Open **Apple menu → System Settings → Privacy & Security**. Scroll down to
   **Security** and click **Open Anyway** next to Threadmark.

   ![The blocked Threadmark message with Open Anyway on the right.](./screenshots/macos-security.webp)

3. When macOS asks **Open “Threadmark.app”?**, click **Open Anyway** again.
   Authenticate if prompted.

   ![The confirmation dialog shows Open Anyway between Move to Trash and Done.](./screenshots/macos-confirm.webp)

### Install Threadmark on Windows

Open the downloaded `setup.exe` or `.msi` file. Microsoft Defender SmartScreen
may show **Windows protected your PC** if the installer is unsigned or still
has few downloads.

1. If you see that warning, select **More info** and check the installer name.
2. Select **Run anyway** only if you trust the installer you downloaded from
   Threadmark’s GitHub releases.
3. If User Account Control asks to let the installer make changes, select
   **Yes**. Follow the prompts to finish installing Threadmark.

If **Run anyway** is unavailable, Windows Smart App Control or your
organization’s security policy may be blocking installation. On a managed
PC, contact your IT administrator. If Windows reports malware, stop the
installation.

## Get started

- [Open a project and learn the writing workflow](/threadmark/writing/)
- [Install the optional GLiNER model for offline named entity recognition (NER)](/threadmark/writing/#install-gliner)
- [Find a menu command or keyboard shortcut](/threadmark/writing/#find-a-command)
- [Organize chapters and scenes](/threadmark/writing/#manage-chapters-and-scenes)
- [Create and manage Story Bible sheets](/threadmark/writing/#manage-sheets-in-the-story-bible-browser)
- [Customize Story Bible templates](/threadmark/writing/#customize-story-bible-templates)
- [Search your vault](/threadmark/writing/#search-a-vault)
- [Edit two files at once](/threadmark/writing/#edit-two-files-at-once)
- [Recover from a save error](/threadmark/writing/#recover-from-a-save-error)
- [Install and use the command-line tools](/threadmark/cli/)
- [Uninstall Threadmark and keep your projects](/threadmark/uninstall/)
- [Explore the vault and frontmatter schema](/threadmark/schema/)

## Support Threadmark

If Threadmark helps you write, you can [support development on Ko-fi](https://ko-fi.com/christopherdenny).

[Third-party licenses for this documentation site](/threadmark/frontend-licenses.txt)
