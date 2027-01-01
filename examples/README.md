# The Dead Man's Key

Three years after Caleb Voss disappeared on Lake Superior, his name turns
up on a drone authorization. In Duluth, a journalist receives a letter
about the ferry that was supposed to have taken his life.

## Open a working copy

Choose **Start with an example** in the Vault Manager. Name your copy
and choose a parent folder. Threadmark initializes a new vault and opens
chapter one. The example ships with the app and works offline.

From the command line, run `threadmark init Janus --with-example` and
choose **Open vault** on the resulting folder.

Start with **A Valid Signature**. Allow about eight minutes. Chapter
summaries, Story Bible sheets and plot threads contain spoilers.

## Explore the manuscript after reading

Follow the [recommended writing workflow](../docs/WRITING.md#recommended-writing-workflow)
for a guided tour of the example.

- Open **Explorer → Chapters → Organize**. Act I introduces the mystery in
  chapter one. Act II follows the investigation through chapters two to four.
  Act III brings the threads together in chapter five.
- Follow the brass key from the cabin to Harbor Lockup. Compare the two
  lighthouse entries in the Story Bible. Which one holds the evidence?
- Open **Story Timeline** and expand **Plot threads**. **Two recovered alive** changes what Nolan’s search
  means to the reader while Mara is still gathering evidence. Compare its
  milestones in **The missing brother** and **The journalist**.
- Trace **The price of publication** from Ruth’s request through the Sunday
  article. Find where **The signed requests** connects three threads.
- Look at the two scenes in chapter two. Compare what Nolan and Priya each
  know about JANUS before either has spoken to the other.
- Type `/export` on a blank line and choose **Reading Copy** with a title
  page to read the story without the planning annotations.

## Maintaining the example

The [JANUS source](janus) contains the act outline, chapters, Story Bible, plot threads
and book metadata. Update the [embedded file list](../crates/core/src/example.rs)
when adding, moving or removing files. The repository ignores untracked
files under `examples/janus/` so opening the source folder cannot add a
local vault identity or generated Git rules. Use `git add -f -- <path>`
for each new authored file. Edits to tracked files work normally.
