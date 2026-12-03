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
writing_goals:
  words: 3000
  reading_time_seconds: 900
---
```

### Manuscript goals (`book.yaml`)

`book.yaml` is optional and may contain other metadata. The vault-wide goals
and reading speed are stored in the following optional mapping:

```yaml
writing_goals:
  words: 80000
  reading_time_seconds: 19200
  wpm: 240
```

`words` and `reading_time_seconds` are positive integer targets; either may be
omitted. `wpm` is a positive, finite number and is only set in `book.yaml`.
It defaults to **240 words per minute** for the whole vault. Chapter goals use
the same target keys in their YAML frontmatter, and do not inherit vault
targets. Missing goals are not zero targets.

Word counts follow the rules below. Reading time is `words * 60 / wpm`,
rounded to the nearest second; progress, remaining, overage and percentages
are derived from those counts and are never stored. Vault word counts sum all
`Chapters/*.md` files, including chapters without goals.

Goal updates re-emit the affected YAML mapping, so YAML comments and formatting
are not retained. Updates reject YAML with explicit tags rather than silently
discarding them; reports can still read such files.

Use `threadmark goal --help` for the CLI. For example:

```text
threadmark goal set my-novel --words 80000 --minutes 320 --wpm 240
threadmark goal set my-novel --chapter 01-the-arrival.md --words 3000 --seconds 900
threadmark goal show my-novel --json
threadmark goal clear my-novel --chapter 01-the-arrival.md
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

### Typed frontmatter parsing

`threadmark_core::parser::parse_chapter_frontmatter` and
`parse_entity_frontmatter` return typed metadata without parsing the body.
They return `None` when frontmatter is absent and a metadata value when it is
present, including for an empty mapping. All documented fields may be absent
or null; empty lists remain distinct from absent lists. Unknown fields are
ignored after validating the whole YAML document, including nested values and
explicit scalar tags. YAML 1.2 core nulls and booleans are not strings;
quoted scalars are strings unless an explicit tag specifies otherwise. Use
`!!str` to explicitly mark a scalar as a string. Documented text fields and
list elements must be strings, and entity `type` must be `character`, `place`,
`faction`, or `item`. Invalid fields or frontmatter return a core parse error.
Mapping key comparison respects custom tags and ignores the order of entries
within mapping keys. Recursive keys use anchor identity, so equivalent cycles
with different anchors are not necessarily detected as duplicates. For
compatibility, custom-tagged scalar keys with a documented field's spelling
are also treated as that field; if differently tagged keys share that spelling,
the last value is used.

### Word counting

`threadmark_core::parser::count_words` counts a Markdown document's body without
interpreting metadata or extracting wikilinks. Frontmatter is recognized only
when the first line is exactly `---`; its closing line must be exactly `---` or
`...`, with LF or CRLF line endings (the closing line may end at EOF). The
frontmatter must contain exactly one valid YAML mapping document, or be
whitespace-only for empty frontmatter. Explicitly tagged core scalars must
have valid values, even in ignored metadata. Invalid, non-mapping, or
multi-document YAML and a missing closing delimiter are parse errors; otherwise
text without the exact initial delimiter is Markdown.

For resource safety, nonempty frontmatter is limited to 8 MiB of YAML, 128
levels of nesting (including expanded aliases), and a cumulative construction
budget of 100,000 nodes and 8 MiB of estimated storage and numeric-conversion
work. Anchors and alias copies count toward this budget. Recursive aliases are
retained without expansion; they can occur in ignored metadata but do not
satisfy documented string or string-list fields. Numeric scalars are limited
to 256 characters/digits, and finite floating-point exponents and their
normalized values must fit a signed 64-bit integer. Exceeding a limit is a
parse error.

Words are maximal runs of Unicode `char::is_alphanumeric` characters.
Non-alphanumeric characters and block boundaries separate words. Inline
formatting preserves adjacency: `inter**nation**al`
counts as one word, while `can't` counts as two. Link labels, image alt text,
inline code, and code block contents are counted, but link destinations and
titles are not. Parsing uses pulldown-cmark's default CommonMark options.
Raw HTML is not interpreted: HTML events, including entire HTML blocks, are
ignored; Markdown text between inline HTML tags is counted and the ignored tags
do not break adjacency.

### Body wikilinks

`threadmark_core::parser::parse_markdown` preserves the original document and
body, and extracts wikilinks from the body in document order. It uses
pulldown-cmark's wikilink syntax: code spans and blocks and escaped links are
not links, while `![[embed]]` is included. Duplicate targets are retained,
surrounding target whitespace is trimmed, empty targets are skipped, and display
text and heading or block fragments are excluded from the target.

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
