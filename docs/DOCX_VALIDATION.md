# DOCX compatibility for [#169](https://github.com/ChristopherScottDenny/threadmark/issues/169)

[Last Ferry](../crates/core/tests/fixtures/export) follows Nolan Voss from
the station to the quay. The first beat spans both chapters. The plot thread
“The fourth call” links it to the resolution. Only the story should travel
with the reader.

## Automated checks

Run from the repository root with `soffice` on PATH and `pypdf` available
to Python 3.

```sh
cargo test -p threadmark-core --lib export::docx -- --include-ignored
cargo test --manifest-path src-tauri/Cargo.toml --lib export::tests
```

On 2026-12-30, macOS 27.2.1, both presets passed package checks and
headless conversion with LibreOfficeDev 26.8.0.0.alpha0 (2c87e51).
Standard Manuscript produced two pages. Reading Copy added an unnumbered
cover. The desktop library tests passed with simulated picker responses.
Exporting both presets with title pages through the CLI left the fixture
byte-for-byte unchanged.

## Interactive checks still pending

Record OS and application versions, preset and any differences for each run.

1. On macOS, Windows and Linux, open a disposable copy of the fixture.
   Check the two milestones in Plot Threads. Follow the
   [export workflow](WRITING.md#export-a-manuscript) for each Word preset.
   Cancel the native picker, verify no output and unchanged selections,
   then retry with a title page and save outside the vault. Compare the
   chapters, book properties, sheets and thread with the originals.
2. Open each file in Microsoft Word and LibreOffice Writer. Check for
   repair prompts. Expect an unnumbered Last Ferry cover, then `Fog & <static>`
   and The Return on separate pages with headers ending in 1 and 2.
   Verify list items 3 and 4, the nested bullet, and a centered `#` or
   `* * *` before the lamp flashes. Confirm the timetable link works.
3. Edit Nolan’s dialogue, save a copy and reopen it. Verify the edit
   persists and the thread title, beat labels and `private-` notes are absent.
