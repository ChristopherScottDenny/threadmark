---
title: Vault and cache schema
description: Reference for Threadmark vault layout, Markdown frontmatter, and local cache data.
---

## 1. Vault Directory Layout (Git-Tracked)

```text
my-novel/
├── book.yaml                  # Optional manuscript metadata & goals
├── Chapters/
│   └── chapter-001.md
├── StoryBible/
│   ├── Characters/
│   │   └── elena-rostova.md
│   └── Places/
│       └── blackwood-harbor.md
└── .threadmark/
    ├── settings.toml          # Optional Chapter Health and proofreading overrides
    ├── config.json            # Portable desktop vault metadata
    ├── templates/             # Optional Markdown sheet bodies
    │   ├── person.md
    │   ├── place.md
    │   └── object.md
    ├── trash/                 # Local only, excluded from revisions and indexing
    ├── dictionary.txt         # Optional, explicitly staged by CLI snapshots
    └── index.sqlite           # Rebuildable SQLite read-cache
```

Moving a Story Bible sheet to Trash preserves its original Markdown bytes
under `.threadmark/trash/<uuid>/<folder>/<filename>.md`, where the folder is
`Characters`, `Places` or `Items`. Each move uses a new UUID. Restore returns
the file to its original path under `StoryBible/` without overwriting a file.

The desktop app creates `.threadmark/config.json` on first open. It stores
`schema_version` (currently 1), `id` (a generated UUID), and `name` (initially
the folder name). Moving the folder preserves this file. The desktop app
keeps paths, display aliases, last-opened Unix timestamps in seconds, and
the startup preference in `vaults.json` in the app configuration directory.
These settings stay on the current device.

## 2. Markdown YAML Frontmatter Schemas

### Chapter (`Chapters/*.md`)

```markdown
---
id: chapter-001
title: The Arrival
position: 1
status: draft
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

<!-- beat: Establish the setting | Introduce the station and atmosphere. -->

The station was nearly empty when Elena stepped through the doors.

---

<!-- beat: The missed calls | Elena discovers three calls from Captain Vance. -->

Rain collected against the glass.
```

Chapter `status` is optional free text. New desktop chapters start with
`draft`. Existing chapters without a status remain unspecified.

Each chapter contains its own prose. Its stable `id` identifies the chapter
and `position` determines chapter order. Only the opening YAML block is
metadata. The body starts with scene 1. A top-level Markdown thematic break
(written as `---` or `***` with blank lines on both sides) starts the next scene.
Blank lines prevent Markdown from interpreting the dashes as a heading
underline. Rules inside code blocks or blockquotes do not split scenes.
Scene numbers follow reading order and are not persistent IDs. A scene title
is optional and lives in the same comment as the goal, POV and location.
For the first scene this comment precedes its prose. For later scenes it
follows the thematic break. The optional final field `ID` identifies the scene.

```md
<!-- scene: POV: Ada | Title: Arrival | ID: 6e4af002-ef41-4199-87a1-b8aebf70ae01 -->
```

A chapter with no breaks or details has an implicit first scene. It needs
no marker. Creating a break assigns UUIDs to the resulting scenes. A header
containing only an ID preserves identity without displaying a scene name.
Editing details keeps the ID. Duplicating a scene or chapter gives the copy
fresh IDs, including its inline beats. Trash restoration preserves IDs.
New desktop chapters and Story Bible sheets use UUIDs
independent of filenames. The vault UUID identifies the book.

Each beat belongs to one scene. Prose before the first beat stays with the
scene. From a beat comment through the next beat, scene divider or chapter end
(exclusive), all prose and notes move with that beat. Moving a scene preserves
its header and all its beats. The last scene leaving a chapter leaves an
implicit empty scene. Moving a chapter updates positions without renaming files.

Optional `Acts.md` in the vault root stores an ordered YAML `acts` list in
frontmatter. Each entry has a UUID `id`, a `title`, a `description` and a
`chapters` list of vault-relative paths. Unassigned chapters precede acts.
An inserted chapter following a grouped chapter inherits that act until
the next assigned chapter. Chapter positions retain the complete reading
order for export. Act headings and descriptions stay out of compiled prose.

Manuscript Trash uses one local `.threadmark/trash/<uuid>/` folder per
deletion. `manuscript.json` records the chapter path, ID, title and time,
plus the zero-based scene index and remaining body digest for a scene.
`chapter.md` holds a removed chapter. A scene has a `scene.md` fragment and
a `before.md` recovery copy of its chapter. Trash is excluded from revisions.

### Chapter annotations

Story beats and editorial notes are standalone HTML comments in reading order.
Simple entries use `<!-- beat: Label -->`, `<!-- beat: Label | Optional note -->`
or `<!-- note: Check the date -->`. A simple beat starts as planned and a
simple note starts as open. The editor also accepts a YAML mapping between
an opening line and a closing line.

```markdown
<!-- beat:
label: The discovery
status: planned
details: |-
  Elena discovers the missing letters.
  Foreshadow the betrayal.
characters: ["[[Elena]]"]
location: "[[Station]]"
tags: [mystery]
-->

<!-- note:
label: Check the date
status: open
priority: high
-->
```

The single-line string `label` is required. Optional fields include a string
`details`, a string `status`, and a list of strings `tags`. Beats also accept a
list of strings `characters` and a string `location`. Notes accept a string
`priority` (low, medium or high). Quote wikilinks in hand-written YAML.
Avoid double hyphens in comment values.

Beat statuses are `planned`, `in progress`, `written`, `revised` and `dropped`.
Note statuses are `open`, `in progress` and `resolved`. Visibility is local
to the editor. Optional scene details still follow the rule on one line,
for example `<!-- scene: Scene goal: Escape | POV: Ada | Location: Port -->`.
Older chapters may still have a YAML `beats` sequence with IDs, positions and
statuses. Threadmark preserves these entries separately when editing prose.

### Inline beat identity and plot threads

A standalone beat in a chapter can have a string `id`. Threadmark generates
UUIDs for new chapter beats and when editing, copying or linking an unidentified beat.
Opening a chapter does not convert existing markers. The older chapter
frontmatter `beats` array remains separate. Keep identifiers unique across the
vault. Use letters, digits, underscores, periods or single hyphens, starting
with a letter, digit or underscore. Do not use double hyphens.

```markdown
<!-- beat:
id: 7352fb90-0d85-441e-83fe-57f8279af023
label: The discovery
details: Elena finds the letters.
status: planned
-->
```

The beat ends implicitly at the next beat or scene boundary. Older
`<!-- beat-end: ID -->` comments are inert and safe to remove. No migration
is required. Move operations preserve IDs and thread memberships. Copies
get fresh IDs. Assign independent IDs to duplicate markers before linking.

Each file under `Plot Threads/*.md` describes one thread. New filenames use
the thread UUID. Renaming a thread changes its title. The Markdown body is
optional and can contain planning notes.

```markdown
---
id: 5bd86355-8964-4ff9-b097-79ca3a2d3041
title: The missing prince
color: "#527acf"
beats:
  - id: 7352fb90-0d85-441e-83fe-57f8279af023
    milestone: turning-point
---
```

Use `beats: []` for an empty thread. A beat may appear once per thread and
in any number of threads. Each membership has an optional milestone chosen
from `introduction`, `development`, `turning-point`, `climax` and `resolution`.
No resolution is required. The timeline derives ordering and spans from
saved chapters in Explorer order. It needs no SQLite records. Thread files
participate in Git revisions and stay outside the exported manuscript.

### Manuscript properties (`book.yaml`)

The optional top-level fields `title`, `subtitle`, `author`, `language`, `genre`,
`series` and `synopsis` are strings. Use a language tag such as `en-US`.
`series_number` is a positive integer. The book title is independent of the
vault name. The desktop editor accepts whole numbers up to 9007199254740991.

```yaml
title: The Blackwood Letters
author: Jane Doe
language: en-US
series: The Rostova Chronicles
series_number: 1
```

#### Writing goals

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

CLI goal updates re-emit the affected YAML mapping, so YAML comments and formatting
are not retained. Updates reject YAML with explicit tags rather than silently
discarding them; reports can still read such files.

Use `threadmark goal --help` for the CLI. For example:

```text
threadmark goal set my-novel --words 80000 --minutes 320 --wpm 240
threadmark goal set my-novel --chapter 01-the-arrival.md --words 3000 --seconds 900
threadmark goal show my-novel --json
threadmark goal clear my-novel --chapter 01-the-arrival.md
```

### Sheet templates

The desktop editor reads `.threadmark/templates/person.md`, `place.md` or
`object.md` when creating the corresponding sheet. A missing file selects
the built-in template. An empty file explicitly selects a blank body.
These UTF-8 Markdown files contain only body content. The editor replaces
each literal `{{name}}` with the canonical name and prepends generated YAML
frontmatter. Templates are included in vault revisions and excluded from
the Story Bible index. Changing a template never rewrites existing sheets.

### Entity Sheet

Sheets live in `StoryBible/Characters/`, `StoryBible/Places/` or `StoryBible/Items/`.
Item sheets use `type: object`. Older vaults can omit the Items folder until
the first item is created.

```yaml
---
title: Elena Rostova
type: person # person | place | organization | event | object | concept | unknown
aliases:
  - Elena
  - Rostova
summary: A naval officer searching for her captain.
first_appearance: "[[chapter-001]]"
tags:
  - protagonist
---
```

Sheet `summary` is optional text. The optional `first_appearance` field
overrides the earliest indexed chapter in manuscript order. The automatic
suggestion is never stored in frontmatter. Empty aliases are omitted on creation.

Custom properties are top-level YAML keys. Text, select values, dates
(`YYYY-MM-DD`) and wikilinks are strings. Numbers, booleans and string lists
use native YAML types. The editor stores no extra field definitions.

When a sheet has no explicit corrections, the index uses its title (or
filename), type and aliases as its entity declaration. Explicit `entities:`
corrections take precedence in the saved index. Live recognition reads sheet
names and aliases directly. The editor can offer multiple candidates for a
shared alias. The saved index leaves conflicting aliases unresolved.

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
list elements must be strings, and entity `type` must be one of
`person`, `place`, `organization`, `event`, `object`, `concept`, or `unknown`
(the former `character`/`faction`/`item` values are no longer accepted).
Invalid fields or frontmatter return a core parse error.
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

### Frontmatter links

`threadmark_core::parser::extract_links` returns frontmatter links followed by
body links as `ExtractedLink { target, origin, line }`. Frontmatter links are
`[[target]]` occurrences in string values under each top-level key (recursively,
in key order); the `entities` correction block is skipped. Display text (`|`)
and fragments (`#`) are dropped. Body links follow the rules above and carry
the 1-based line in the original document. `parse_markdown` is unchanged.

## 3. Link Normalization and Entity Resolution

**Normalization (version 1)** — `threadmark_core::normalize::normalize_link`
produces the canonical lookup key (`LinkKey`): Unicode NFC, full Unicode
lowercase, NFC again, then every run of Unicode whitespace becomes one space
and the ends are trimmed. There is no fuzzy matching, stemming, or punctuation
stripping. The original link text is always kept separately for display and
diagnostics (`Elena Rostova` and `elena  rostova` share the key `elena rostova`).

**Entities** are created automatically for every link whose key is new; links
with the same key resolve to one entity. The display name is the first original
text seen (documents in relative-path order). Discovered entities have kind
`unknown`.

**Built-in kinds:** `person`, `place`, `organization`, `event`, `object`,
`concept`, `unknown`. The set is closed (no user-defined kinds) but the Rust
enum is `#[non_exhaustive]` so future versions can add built-ins.

### User corrections (authoritative, in Markdown)

Any document may contain an `entities:` list. Threadmark never writes it.

```yaml
entities:
  - name: "[[Elena Rostova]]"   # required; matched by normalized key
    type: person                # optional built-in kind
    display_name: Elena Rostova # optional
    canonical_name: Elena Vance # optional; renames the key (old key becomes an alias)
    aliases: [Elena, Rostova]   # optional; links to an alias resolve to this entity
```

Corrections apply to the whole vault and override discovered data. They are
re-read on every rebuild, so rebuilding always preserves them. Conflicts are
never resolved silently and never depend on traversal order:

- Different `type`, `display_name`, or `canonical_name` values for one entity
  across documents: the conflicting field is left at its discovered value.
- An alias claimed by several entities, or equal to another declared entity's
  name: the alias is not applied.
- A `canonical_name` equal to another existing name: the rename is not applied.

Each conflict is reported (entity, field, and every claiming document, sorted)
and stored in the `conflicts` table; indexing of everything else continues.
Equal values in several documents are not conflicts. An invalid `entities:`
block (bad type, missing name) is a parse error for that document, which is
reported and skipped.

## 4. Disposable SQLite Cache (`.threadmark/index.sqlite`)

Derived data, Git-ignored, safe to delete at any time. Source Markdown is only
read. On a full rebuild, entity and document ids are assigned in sorted canonical-name / path order
so identical sources give identical content (only `last_rebuild_unix` differs).

```sql
meta(key PRIMARY KEY, value)   -- schema_version, indexer_version, parser_version,
                               -- normalization_version, last_rebuild_unix
documents(id PRIMARY KEY, path UNIQUE, title, frontmatter_json, input_json, fingerprint, scanned)
paragraphs(id PRIMARY KEY, document_id -> documents, ordinal, body)
prose(body)  -- FTS5 over paragraphs
entities(id PRIMARY KEY, canonical_name UNIQUE, display_name, kind,
         kind_source CHECK IN ('discovered','correction'))
entity_aliases(alias_key PRIMARY KEY, entity_id -> entities, alias_display)
links(id PRIMARY KEY, document_id -> documents, entity_id -> entities,
      original_text, origin, line)      -- origin: 'body' | 'frontmatter:<field>'
appearances(document_id -> documents, entity_id -> entities, scene, line, text, linked, excerpt, ordinal)
tags(document_id -> documents, tag, PRIMARY KEY(document_id, tag))
conflicts(entity_key, field, document_path, value)
```

`fingerprint` is an FNV-1a 64-bit hex digest of the file bytes (change
detection only). `frontmatter_json` is the frontmatter as JSON with sorted keys.
The full DDL is in `crates/core/src/index/schema.rs`.

Schema version 4 adds `paragraphs(id, document_id, ordinal, body)` and the
external-content FTS5 table `prose`. Each nonempty rendered text block has
a zero-based ordinal within its file. The trigram tokenizer supports substring
queries. Inserts and cascading deletes update FTS through triggers in the
same transaction. Refresh replaces a changed file’s paragraphs as a unit.
Unsaved editor overrides remain in memory. Search verifies literal ranges
against visible text and reports UTF-16 offsets to the editor.

Schema version 3 adds saved chapter appearances. The editor populates these
on first refresh after a rebuild, including for chapters with zero matches.
A prose edit clears the chapter's scanned flag. Resolution changes invalidate
all scenes. Lines and scenes start at one, while ordinal counts identical
source spellings within a scene from zero. The editor counts body wikilinks
once and detects unlinked names using the resolved dictionary. It excludes
YAML, code and ordinary Markdown links. These rows are disposable.

The cache also stores extracted links and corrections in `input_json`.
For character and place sheets without an explicit `entities` list, the
title (or filename), type and aliases supply the entity declaration.
The editor compares fingerprints and only parses changed documents. It
updates tags and document metadata in place, preserving document IDs.
When resolution inputs change, it resolves the complete set of cached
inputs in one transaction because aliases and conflicts are vault-wide.
Use paths and canonical names across refreshes, since numeric IDs can change.

### Rebuild

`threadmark_core::index::rebuild` scans `*.md` files (skipping hidden
directories such as `.git` and `.threadmark`) in relative-path order, parses
frontmatter and bodies, extracts and normalizes links, registers entities,
applies corrections, detects conflicts, writes `index.sqlite.tmp` in one
transaction, validates it (integrity check, foreign keys, row counts), and then
swaps it over `index.sqlite`. An interrupted rebuild leaves the previous cache
(or none). Parser, resolution, and SQLite code are separate modules
(`parser`, `normalize`, `entity`/`corrections`, `index`).

### Lifecycle and errors

`index::ensure` reuses a valid cache and rebuilds when the file is missing,
empty, not a database or corrupt, or when `schema_version`, `indexer_version`,
`parser_version`, or `normalization_version` differ from the running build.
There are no in-place migrations: any version change means a full rebuild.
Permission and database locking errors are returned as errors and never treated
as corruption. Error kinds stay distinguishable: `ThreadmarkError::Parse`
(per-document parser errors, reported in `RebuildReport::document_errors`),
entity-resolution conflicts (`RebuildReport::conflicts`), `Db`, and `Io`/`IoAt`
(filesystem) errors.

CLI: `threadmark index rebuild <vault> [--json]` (exit code 3 if conflicts or
parse errors were reported) and `threadmark index status <vault> [--json]`.

## Settings files

Application preferences live in `Threadmark/settings.toml` under the platform
configuration directory, or at `THREADMARK_SETTINGS` when set. Every key is
optional. The following example shows a customized application file.

```toml
[appearance]
theme = "nord-dark"
font = "Literata"
font_size = 20
line_height = 1.65
line_width = 68

[writing]
typewriter = true
focus_highlight = "paragraph"

[layout]
explorer = "icons"
explorer_width = 256

[analysis]
delay_ms = 1000

[proofreading]
language = "UK"

[chapter_health]
enabled = true
checks = ["title", "summary", "pov", "location", "character_links"]
```

An optional `.threadmark/settings.toml` in a vault may contain only
`[chapter_health]` and `[proofreading]`. Each supplied key replaces the
application value, including an entire checks array. Omitted keys inherit
application values, then built-in defaults. Language accepts `off`, `US`,
`UK`, `CA`, `AU` and `IN`. See [Chapter Health](CLI.md#chapter-health) for checks.

On first use the desktop imports existing local preferences where TOML has no
explicit value. It retains the legacy `settings.health.json` as a backup and
records `health_migrated = true` at the top level after migration to prevent
a reset from importing it again. Credentials, recent projects, reports and
manuscript data stay outside these files.
