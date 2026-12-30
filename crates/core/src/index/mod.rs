//! Disposable SQLite index (`.threadmark/index.sqlite`) derived from Markdown.
//!
//! - [`crate::index::rebuild`] scans the vault, extracts links and corrections, resolves
//!   entities, and atomically replaces the cache. Markdown is only read.
//! - [`crate::index::status`] classifies the existing cache without modifying it.
//! - [`crate::index::ensure`] reuses a valid cache or rebuilds a missing, empty, corrupt, or
//!   version-incompatible one. Permission and locking failures are returned as
//!   errors and never cause the cache to be deleted.
//!
//! SQLite access lives in `store` and only sees an [`crate::index::IndexSnapshot`] of
//! plain data; parsing and resolution know nothing about SQLite.

mod appearances;
pub use appearances::Appearance;
mod editor;
pub use editor::{rebuild_editor, refresh_editor, Backlink, EditorEntity, EditorIndex};
pub(crate) mod rebuild;
pub mod schema;
pub mod search;
mod store;

pub use rebuild::{ensure, rebuild};
pub use store::{logical_dump, status};

use serde::{Deserialize, Serialize};

use crate::corrections::ResolutionConflict;
use crate::entity::{Entity, ResolvedLink};

/// Relative location of the cache within a vault.
pub const CACHE_PATH: &str = ".threadmark/index.sqlite";

/// A document row.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentRecord {
    /// Relative path with `/` separators.
    pub path: String,
    /// Frontmatter `title`, if present.
    pub title: Option<String>,
    /// Frontmatter as JSON (keys sorted), if present.
    pub frontmatter_json: Option<String>,
    /// FNV-1a 64-bit hex digest of the file bytes (change detection only).
    pub fingerprint: String,
    /// Extracted links and corrections for incremental resolution.
    pub input_json: String,
    /// Visible text blocks in reading order.
    pub paragraphs: Vec<String>,
}

/// Everything written to the cache by one rebuild.
#[derive(Debug, Clone, Default)]
pub struct IndexSnapshot {
    /// Documents.
    pub documents: Vec<DocumentRecord>,
    /// Resolved entities.
    pub entities: Vec<Entity>,
    /// Resolved links.
    pub links: Vec<ResolvedLink>,
    /// `(document path, tag)` pairs.
    pub tags: Vec<(String, String)>,
    /// Correction conflicts.
    pub conflicts: Vec<ResolutionConflict>,
}

/// A document that could not be indexed (parse error); other documents continue.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DocumentError {
    /// Relative path.
    pub path: String,
    /// Parse error message.
    pub message: String,
}

/// Outcome of a rebuild.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RebuildReport {
    /// Indexed documents.
    pub documents: usize,
    /// Resolved entities.
    pub entities: usize,
    /// Resolved links.
    pub links: usize,
    /// Entity-resolution errors (conflicting corrections).
    pub conflicts: Vec<ResolutionConflict>,
    /// Documents skipped because of parser errors.
    pub document_errors: Vec<DocumentError>,
}

/// Version metadata stored in the cache.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CacheMeta {
    /// Cache schema version.
    pub schema_version: u32,
    /// Threadmark version that wrote the cache.
    pub indexer_version: String,
    /// Parser/extraction version.
    pub parser_version: u32,
    /// Link normalization version.
    pub normalization_version: u32,
    /// Unix seconds of the last successful rebuild.
    pub last_rebuild_unix: u64,
}

/// State of an existing cache.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CacheStatus {
    /// No cache file.
    Missing,
    /// Zero-length cache file.
    Empty,
    /// Not a readable SQLite database.
    Corrupt(String),
    /// Readable but written by an incompatible version or layout.
    Incompatible(String),
    /// Usable by this version.
    Valid(CacheMeta),
}

/// What [`ensure`] did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ensured {
    /// The existing cache was valid.
    Reused(CacheMeta),
    /// The cache was rebuilt because of `reason`.
    Rebuilt {
        /// Previous status.
        reason: CacheStatus,
        /// Rebuild result.
        report: RebuildReport,
    },
}

/// Check saved documents, book metadata and entity claims without opening SQLite.
pub fn validate(root: &std::path::Path) -> crate::error::Result<RebuildReport> {
    inspect_report(root, true)
}

/// Preview the exact set of documents a rebuild would index without writing files.
pub fn preview(root: &std::path::Path) -> crate::error::Result<RebuildReport> {
    inspect_report(root, false)
}
fn inspect_report(root: &std::path::Path, strict: bool) -> crate::error::Result<RebuildReport> {
    let (snapshot, mut document_errors) = rebuild::inspect(root, strict)?;
    if strict {
        if let Err(error) = crate::goals::book::load(root) {
            match error {
                crate::error::ThreadmarkError::Parse(message) => {
                    document_errors.push(DocumentError {
                        path: "book.yaml".into(),
                        message,
                    })
                }
                other => return Err(other),
            }
        }
    }
    Ok(RebuildReport {
        documents: snapshot.documents.len(),
        entities: snapshot.entities.len(),
        links: snapshot.links.len(),
        conflicts: snapshot.conflicts,
        document_errors,
    })
}
