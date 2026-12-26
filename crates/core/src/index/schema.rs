//! Cache layout and version constants. Bumping any version forces a full rebuild.

pub use crate::normalize::NORMALIZATION_VERSION;

/// Physical schema version of `index.sqlite`.
pub const SCHEMA_VERSION: u32 = 4;

/// Version of link/frontmatter/correction extraction semantics.
pub const PARSER_VERSION: u32 = 1;

/// Threadmark version recorded as the indexer version.
pub fn indexer_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

pub(super) const DDL: &str = "
CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE documents (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    title TEXT,
    frontmatter_json TEXT,
    input_json TEXT NOT NULL,
    scanned INTEGER NOT NULL DEFAULT 0,
    fingerprint TEXT NOT NULL
);
CREATE TABLE paragraphs (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    body TEXT NOT NULL,
    UNIQUE(document_id, ordinal)
);
CREATE VIRTUAL TABLE prose USING fts5(body, content='paragraphs', content_rowid='id', tokenize='trigram');
CREATE TRIGGER prose_insert AFTER INSERT ON paragraphs BEGIN
    INSERT INTO prose(rowid,body) VALUES(new.id,new.body);
END;
CREATE TRIGGER prose_delete AFTER DELETE ON paragraphs BEGIN
    INSERT INTO prose(prose,rowid,body) VALUES('delete',old.id,old.body);
END;
CREATE TABLE entities (
    id INTEGER PRIMARY KEY,
    canonical_name TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    kind TEXT NOT NULL,
    kind_source TEXT NOT NULL CHECK (kind_source IN ('discovered', 'correction'))
);
CREATE TABLE entity_aliases (
    alias_key TEXT PRIMARY KEY,
    entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    alias_display TEXT NOT NULL
);
CREATE TABLE links (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    original_text TEXT NOT NULL,
    origin TEXT NOT NULL,
    line INTEGER
);
CREATE INDEX links_entity ON links(entity_id);
CREATE INDEX links_document ON links(document_id);
CREATE TABLE appearances (
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    scene INTEGER NOT NULL, line INTEGER NOT NULL, text TEXT NOT NULL,
    linked INTEGER NOT NULL, excerpt TEXT NOT NULL, ordinal INTEGER NOT NULL
);
CREATE INDEX appearances_document ON appearances(document_id);
CREATE INDEX appearances_entity ON appearances(entity_id);
CREATE TABLE tags (
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    tag TEXT NOT NULL,
    PRIMARY KEY (document_id, tag)
);
CREATE TABLE conflicts (
    entity_key TEXT NOT NULL,
    field TEXT NOT NULL,
    document_path TEXT NOT NULL,
    value TEXT NOT NULL
);
";
