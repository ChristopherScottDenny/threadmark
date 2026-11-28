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
