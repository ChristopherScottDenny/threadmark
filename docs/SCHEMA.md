# Threadmark Vault & Cache Schema

## 1. Vault Directory Layout (Git-Tracked)
```text
my-novel/
├── book.yaml                  # Optional chapter ordering & export metadata
├── Chapters/
│   └── 01-the-arrival.md
├── StoryBible/
│   ├── Characters/
│   │   └── elena-rostova.md
│   └── Places/
│       └── blackwood-harbor.md
└── .threadmark/               # Ignored by Git (.gitignore)
    └── index.sqlite           # Rebuildable SQLite read-cache
```

## 2. Markdown YAML Frontmatter Schemas

### Chapter (`Chapters/*.md`)
```yaml
---
title: The Arrival
pov: "[[Elena Rostova]]"
location: "[[Blackwood Harbor]]"
characters:
  - "[[Elena Rostova]]"
places:
  - "[[Blackwood Harbor]]"
tags:
  - act-1
summary: Elena arrives in Blackwood Harbor searching for Captain Vance.
---
```

### Entity Sheet (`StoryBible/Characters/*.md` or `StoryBible/Places/*.md`)
```yaml
---
type: character # character | place | faction | item
aliases:
  - Elena
  - Rostova
first_appearance: "[[01-the-arrival]]"
tags:
  - protagonist
---
```

### Body wikilinks

`threadmark_core::parser::parse_markdown` preserves the full source as `content`
and the unchanged text after any complete frontmatter block as `body`. It
recognizes the same delimiter lines and line endings described below, but does
not validate the YAML; an unclosed block is treated as body text. Wikilinks
are scanned from the raw body, including code and HTML, in document order.
The trimmed target before the first `|` is collected, including duplicates;
empty targets and links spanning lines are ignored.

### Word counting

`threadmark_core::parser::count_words` counts a Markdown document's body without
interpreting metadata or extracting wikilinks. Frontmatter is recognized only
when the first line is exactly `---`; its closing line must be exactly `---` or
`...`, with LF or CRLF line endings (the closing line may end at EOF). The
frontmatter must contain exactly one valid YAML mapping document, or be
whitespace-only for empty frontmatter. Invalid, non-mapping, or multi-document
YAML and a missing closing delimiter are parse errors; otherwise text without
the exact initial delimiter is Markdown.

Words are maximal runs of Unicode `char::is_alphanumeric` characters.
Non-alphanumeric characters and block boundaries separate words. Inline
formatting preserves adjacency: `inter**nation**al`
counts as one word, while `can't` counts as two. Link labels, image alt text,
inline code, and code block contents are counted, but link destinations and
titles are not. Parsing uses pulldown-cmark's default CommonMark options.
Raw HTML is not interpreted: HTML events, including entire HTML blocks, are
ignored; Markdown text between inline HTML tags is counted and the ignored tags
do not break adjacency.

## 3. Disposable SQLite Cache (`.threadmark/index.sqlite`)
Rebuilt automatically from `.md` files if missing or corrupted.

```sql
CREATE TABLE IF NOT EXISTS files (
    path TEXT PRIMARY KEY,
    content_hash TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    chapter_order INTEGER
);

CREATE TABLE IF NOT EXISTS entities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    canonical_name TEXT NOT NULL UNIQUE,
    entity_type TEXT NOT NULL,
    file_path TEXT NOT NULL,
    aliases_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS mentions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    chapter_path TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,
    line_number INTEGER NOT NULL,
    char_start INTEGER NOT NULL,
    char_end INTEGER NOT NULL,
    is_linked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS daily_stats (
    date TEXT PRIMARY KEY,
    words_added INTEGER NOT NULL DEFAULT 0,
    words_deleted INTEGER NOT NULL DEFAULT 0
);
```
