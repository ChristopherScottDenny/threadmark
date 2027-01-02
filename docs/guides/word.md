---
title: Export to Word
---

Type `/export` on a blank line and choose **Word document (.docx)**. Select your chapters, choose a layout, then choose **Export** and a destination.

## Word layouts

| Preset | Body font | Line spacing | Margins | First-line indent | Scene break |
| --- | --- | --- | --- | --- | --- |
| Standard Manuscript (default) | Times New Roman, 12 pt | Double | 1 inch | ½ inch | `#` |
| Reading Copy | Georgia, 11 pt | 1.5 | ¾ inch | ¼ inch | `* * *` |

Leave the separator empty for the preset default or type a custom mark.
Each chapter starts on a new page. The optional title page uses the title,
subtitle and author from Book Properties. A missing title falls back to the
vault name. Running headers and page numbers start on the first chapter.

Word paragraphs, headings, emphasis, lists, quotes and web or email links
remain editable. Wikilinks become their caption or target. Local links and
images contribute their visible text or alt text only. Raw HTML is omitted.
If the reader lacks a preset font, their application may substitute another
font and change line breaks and pagination. Review the exported copy before
sharing it, especially if your manuscript uses custom Markdown or HTML.

For example, `[[Nolan Voss|Nolan]]` prints as “Nolan”. A beat spanning
two chapters and its plot thread stay in the vault. Any planning notes
typed as ordinary paragraphs will still appear in the Word document.
Before sharing, check the first page of each chapter and follow any links
to make sure their destinations are suitable for readers.
