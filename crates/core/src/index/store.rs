//! SQLite persistence. Knows nothing about parsing or resolution rules.

use rusqlite::{params, Connection, ErrorCode, OpenFlags};
use std::path::Path;

use super::schema::{self, DDL};
use super::{CacheMeta, CacheStatus, IndexSnapshot};
use crate::error::{Result, ThreadmarkError};
use crate::parser::LinkOrigin;

/// Writes `snapshot` to a new database at `path` in one transaction and
/// validates it before returning. `path` must not already exist.
pub(super) fn write_new(path: &Path, snapshot: &IndexSnapshot, now_unix: u64) -> Result<()> {
    let mut conn = Connection::open(path)?;
    conn.pragma_update(None, "foreign_keys", true)?;
    conn.pragma_update(None, "journal_mode", "DELETE")?;
    let tx = conn.transaction()?;
    tx.execute_batch(DDL)?;

    let mut documents = snapshot.documents.iter().collect::<Vec<_>>();
    documents.sort_by(|a, b| a.path.cmp(&b.path));
    {
        let mut insert = tx.prepare(
            "INSERT INTO documents (id, path, title, frontmatter_json, fingerprint,input_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )?;
        for (index, doc) in documents.iter().enumerate() {
            insert.execute(params![
                index as i64 + 1,
                doc.path,
                doc.title,
                doc.frontmatter_json,
                doc.fingerprint,
                doc.input_json
            ])?;
            write_paragraphs(&tx, index as i64 + 1, &doc.paragraphs)?;
        }
    }
    let document_id = |path: &str| -> Result<i64> {
        documents
            .binary_search_by(|doc| doc.path.as_str().cmp(path))
            .map(|index| index as i64 + 1)
            .map_err(|_| ThreadmarkError::Cache(format!("unknown document '{path}'")))
    };

    write_resolution(&tx, snapshot, &document_id)?;
    for (path, tag) in &snapshot.tags {
        tx.execute(
            "INSERT OR IGNORE INTO tags (document_id, tag) VALUES (?1, ?2)",
            params![document_id(path)?, tag],
        )?;
    }
    for (key, value) in [
        ("schema_version", schema::SCHEMA_VERSION.to_string()),
        ("indexer_version", schema::indexer_version().to_owned()),
        ("parser_version", schema::PARSER_VERSION.to_string()),
        (
            "normalization_version",
            schema::NORMALIZATION_VERSION.to_string(),
        ),
        ("last_rebuild_unix", now_unix.to_string()),
    ] {
        tx.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
    }
    tx.commit()?;
    validate(&conn, snapshot)
}

fn validate(conn: &Connection, snapshot: &IndexSnapshot) -> Result<()> {
    let fail = |message: String| Err(ThreadmarkError::Cache(message));
    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    if integrity != "ok" {
        return fail(format!("integrity check failed: {integrity}"));
    }
    let violations: i64 =
        conn.query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })?;
    if violations != 0 {
        return fail(format!("{violations} foreign key violations"));
    }
    // rank=1 checks FTS postings against the external content table too.
    conn.execute(
        "INSERT INTO prose(prose,rank) VALUES('integrity-check',1)",
        [],
    )?;
    for (table, expected) in [
        (
            "paragraphs",
            snapshot.documents.iter().map(|d| d.paragraphs.len()).sum(),
        ),
        ("documents", snapshot.documents.len()),
        ("entities", snapshot.entities.len()),
        ("links", snapshot.links.len()),
    ] {
        let actual: i64 = conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })?;
        if actual != expected as i64 {
            return fail(format!("{table} has {actual} rows, expected {expected}"));
        }
    }
    Ok(())
}

/// Classifies the cache at `path` without modifying it.
///
/// Corruption is reported as [`CacheStatus::Corrupt`]; permission, locking, and
/// other database failures are returned as errors.
pub(super) fn read_status(path: &Path) -> Result<CacheStatus> {
    let metadata = match std::fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(CacheStatus::Missing)
        }
        Err(source) => {
            return Err(ThreadmarkError::IoAt {
                path: path.to_path_buf(),
                source,
            })
        }
    };
    if metadata.len() == 0 {
        return Ok(CacheStatus::Empty);
    }
    match inspect(path) {
        Err(ThreadmarkError::Db(error)) if is_corruption(&error) => {
            Ok(CacheStatus::Corrupt(error.to_string()))
        }
        other => other,
    }
}

fn is_corruption(error: &rusqlite::Error) -> bool {
    matches!(
        error,
        rusqlite::Error::SqliteFailure(failure, _)
            if matches!(failure.code, ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt)
    )
}

fn inspect(path: &Path) -> Result<CacheStatus> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let check: String = conn.query_row("PRAGMA quick_check", [], |row| row.get(0))?;
    if check != "ok" {
        return Ok(CacheStatus::Corrupt(format!("quick check failed: {check}")));
    }
    let has_meta: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'meta'",
        [],
        |row| row.get(0),
    )?;
    if has_meta == 0 {
        return Ok(CacheStatus::Incompatible(
            "not a Threadmark cache (no meta table)".into(),
        ));
    }
    let get = |key: &str| -> Result<Option<String>> {
        match conn.query_row("SELECT value FROM meta WHERE key = ?1", [key], |row| {
            row.get::<_, String>(0)
        }) {
            Ok(value) => Ok(Some(value)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(error) => Err(error.into()),
        }
    };
    let number = |key: &str| -> Result<Option<u64>> { Ok(get(key)?.and_then(|v| v.parse().ok())) };

    let (schema_version, parser_version, normalization_version, indexer_version, rebuilt) = (
        number("schema_version")?,
        number("parser_version")?,
        number("normalization_version")?,
        get("indexer_version")?,
        number("last_rebuild_unix")?,
    );
    let mismatch = |name: &str, found: Option<u64>, expected: u32| {
        (found != Some(u64::from(expected)))
            .then(|| format!("{name} is {found:?}, expected {expected}"))
    };
    if let Some(reason) = mismatch("schema_version", schema_version, schema::SCHEMA_VERSION)
        .or_else(|| mismatch("parser_version", parser_version, schema::PARSER_VERSION))
        .or_else(|| {
            mismatch(
                "normalization_version",
                normalization_version,
                schema::NORMALIZATION_VERSION,
            )
        })
    {
        return Ok(CacheStatus::Incompatible(reason));
    }
    if indexer_version.as_deref() != Some(schema::indexer_version()) {
        return Ok(CacheStatus::Incompatible(format!(
            "indexer_version is {indexer_version:?}, expected {:?}",
            schema::indexer_version()
        )));
    }
    let Some(last_rebuild_unix) = rebuilt else {
        return Ok(CacheStatus::Incompatible(
            "missing last_rebuild_unix".into(),
        ));
    };
    Ok(CacheStatus::Valid(CacheMeta {
        schema_version: schema::SCHEMA_VERSION,
        indexer_version: schema::indexer_version().to_owned(),
        parser_version: schema::PARSER_VERSION,
        normalization_version: schema::NORMALIZATION_VERSION,
        last_rebuild_unix,
    }))
}

/// Reports the cache status for the vault rooted at `root`.
pub fn status(root: impl AsRef<Path>) -> Result<CacheStatus> {
    read_status(&root.as_ref().join(super::CACHE_PATH))
}

/// Dumps all tables except the rebuild timestamp as sorted text rows, for
/// verifying that two rebuilds are logically equivalent.
pub fn logical_dump(root: impl AsRef<Path>) -> Result<Vec<String>> {
    let conn = Connection::open_with_flags(
        root.as_ref().join(super::CACHE_PATH),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    let queries = [
        ("meta", "SELECT key || '=' || value FROM meta WHERE key != 'last_rebuild_unix' ORDER BY key"),
        ("documents", "SELECT id || '|' || path || '|' || IFNULL(title,'~') || '|' || IFNULL(frontmatter_json,'~') || '|' || fingerprint FROM documents ORDER BY id"),
        ("paragraphs", "SELECT document_id || '|' || ordinal || '|' || body FROM paragraphs ORDER BY document_id, ordinal"),
        ("entities", "SELECT id || '|' || canonical_name || '|' || display_name || '|' || kind || '|' || kind_source FROM entities ORDER BY id"),
        ("entity_aliases", "SELECT alias_key || '|' || entity_id || '|' || alias_display FROM entity_aliases ORDER BY alias_key"),
        ("links", "SELECT document_id || '|' || entity_id || '|' || original_text || '|' || origin || '|' || IFNULL(line,'~') FROM links ORDER BY id"),
        ("tags", "SELECT document_id || '|' || tag FROM tags ORDER BY document_id, tag"),
        ("conflicts", "SELECT entity_key || '|' || field || '|' || document_path || '|' || value FROM conflicts ORDER BY rowid"),
    ];
    let mut rows = Vec::new();
    for (table, query) in queries {
        let mut statement = conn.prepare(query)?;
        for row in statement.query_map([], |row| row.get::<_, String>(0))? {
            rows.push(format!("{table}: {}", row?));
        }
    }
    Ok(rows)
}

pub(super) fn write_resolution(
    tx: &Connection,
    snapshot: &IndexSnapshot,
    document_id: &impl Fn(&str) -> Result<i64>,
) -> Result<()> {
    for entity in &snapshot.entities {
        tx.execute(
            "INSERT INTO entities (id, canonical_name, display_name, kind, kind_source)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                entity.id,
                entity.canonical_name.as_str(),
                entity.display_name,
                entity.kind.as_str(),
                entity.kind_source.as_str()
            ],
        )?;
        for alias in &entity.aliases {
            tx.execute(
                "INSERT INTO entity_aliases (alias_key, entity_id, alias_display)
                 VALUES (?1, ?2, ?3)",
                params![alias.key.as_str(), entity.id, alias.display],
            )?;
        }
    }
    for link in &snapshot.links {
        let origin = match &link.origin {
            LinkOrigin::Body => "body".to_owned(),
            LinkOrigin::Frontmatter { field } => format!("frontmatter:{field}"),
        };
        tx.execute(
            "INSERT INTO links (document_id, entity_id, original_text, origin, line)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                document_id(&link.path)?,
                link.entity_id,
                link.original_text,
                origin,
                link.line.map(|line| line as i64)
            ],
        )?;
    }
    for conflict in &snapshot.conflicts {
        for claim in &conflict.claims {
            tx.execute(
                "INSERT INTO conflicts (entity_key, field, document_path, value)
                 VALUES (?1, ?2, ?3, ?4)",
                params![
                    conflict.entity,
                    conflict.field.as_str(),
                    claim.path,
                    claim.value
                ],
            )?;
        }
    }
    Ok(())
}

pub(super) fn write_paragraphs(db: &Connection, id: i64, blocks: &[String]) -> Result<()> {
    let mut insert =
        db.prepare_cached("INSERT INTO paragraphs(document_id,ordinal,body) VALUES(?,?,?)")?;
    for (ordinal, body) in blocks.iter().enumerate() {
        insert.execute(params![id, ordinal as i64, body])?;
    }
    Ok(())
}
