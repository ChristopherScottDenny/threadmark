//! Editor-facing projection of saved, explicit links.
use super::{
    rebuild::{fingerprint, parse_document, scan},
    store, IndexSnapshot, CACHE_PATH,
};
use crate::{
    entity::{resolve, DocumentInput},
    error::{Result, ThreadmarkError},
};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::{collections::BTreeMap, path::Path};

/// Saved link location.
#[derive(Serialize, Debug)]
pub struct Backlink {
    /// Vault-relative source.
    pub path: String,
    /// One-based Markdown line, absent for YAML.
    pub line: Option<i64>,
    /// Target spelling used in the document.
    pub target: String,
}
/// Completion candidate and its explicit references.
#[derive(Serialize, Debug)]
pub struct EditorEntity {
    /// Resolved entity type.
    pub kind: String,
    /// Author-facing label.
    pub name: String,
    /// Stable normalized target.
    pub key: String,
    /// Alternate spellings.
    pub aliases: Vec<String>,
    /// Includes frontmatter references.
    pub links: Vec<Backlink>,
}
/// Saved index state.
#[derive(Serialize, Debug)]
pub struct EditorIndex {
    /// Number of successfully indexed chapter files.
    pub chapters: usize,
    /// Indexed entities.
    pub entities: Vec<EditorEntity>,
    /// Files with invalid Markdown metadata.
    pub skipped: Vec<String>,
}

/// Reconcile the cache and return one consistent snapshot for local UI queries.
pub fn refresh_editor(root: &Path) -> Result<EditorIndex> {
    update_editor(root, false)
}

/// Atomically rebuild the cache before returning the editor projection.
pub fn rebuild_editor(root: &Path) -> Result<EditorIndex> {
    update_editor(root, true)
}

fn update_editor(root: &Path, rebuild: bool) -> Result<EditorIndex> {
    for path in [
        ".gitignore",
        ".threadmark",
        CACHE_PATH,
        ".threadmark/index.sqlite-journal",
        ".threadmark/index.sqlite-wal",
        ".threadmark/index.sqlite-shm",
    ] {
        if root.join(path).is_symlink() {
            return Err(ThreadmarkError::Cache(format!("Linked cache path: {path}")));
        }
    }
    if rebuild {
        super::rebuild(root)?;
    } else {
        super::ensure(root)?;
    }
    let mut db = Connection::open(root.join(CACHE_PATH))?;
    db.pragma_update(None, "foreign_keys", true)?;
    let tx = db.transaction()?;
    let mut old = BTreeMap::new();
    for row in tx
        .prepare("SELECT path,id,fingerprint,input_json FROM documents")?
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                (
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ),
            ))
        })?
    {
        let (path, data) = row?;
        old.insert(path, data);
    }
    let mut skipped = vec![];
    let mut inputs = Vec::<DocumentInput>::new();
    let mut ids = BTreeMap::new();
    let mut changed = false;
    for (path, file) in scan(root)? {
        let bytes = std::fs::read(file)?;
        let hash = fingerprint(&bytes);
        if let Some((id, previous, json)) = old.get(&path) {
            if previous == &hash {
                if let Ok(input) = serde_json::from_str::<DocumentInput>(json) {
                    if input.path == path {
                        ids.insert(path.clone(), *id);
                        inputs.push(input);
                        old.remove(&path);
                        continue;
                    }
                }
            }
        }
        let parsed = std::str::from_utf8(&bytes)
            .map_err(|_| ThreadmarkError::Parse("Invalid UTF-8".into()))
            .and_then(|text| parse_document(&path, text, hash));
        let (doc, input, tags) = match parsed {
            Ok(value) => value,
            Err(ThreadmarkError::Parse(_)) => {
                skipped.push(path);
                continue;
            }
            Err(e) => return Err(e),
        };
        // Prose-only edits keep every previously resolved relationship intact.
        changed |= old
            .remove(&path)
            .is_none_or(|(_, _, json)| json != doc.input_json);
        let id: i64 = tx.query_row(
            "INSERT INTO documents(path,title,frontmatter_json,fingerprint,input_json)
             VALUES(?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET
             title=excluded.title, frontmatter_json=excluded.frontmatter_json,
             fingerprint=excluded.fingerprint, input_json=excluded.input_json RETURNING id",
            params![
                path,
                doc.title,
                doc.frontmatter_json,
                doc.fingerprint,
                doc.input_json
            ],
            |r| r.get(0),
        )?;
        tx.execute("DELETE FROM tags WHERE document_id=?", [id])?;
        for tag in tags {
            tx.execute("INSERT OR IGNORE INTO tags VALUES(?,?)", params![id, tag])?;
        }
        ids.insert(path, id);
        inputs.push(input);
    }
    if changed || !old.is_empty() {
        for path in old.keys() {
            tx.execute("DELETE FROM documents WHERE path=?", [path])?;
        }
        // Alias conflicts and deterministic entity IDs can change across the entire vault.
        let resolved = resolve(&inputs);
        tx.execute_batch("DELETE FROM entities; DELETE FROM conflicts;")?;
        let snapshot = IndexSnapshot {
            entities: resolved.entities,
            links: resolved.links,
            conflicts: resolved.conflicts,
            ..Default::default()
        };
        store::write_resolution(&tx, &snapshot, &|path| {
            ids.get(path)
                .copied()
                .ok_or_else(|| ThreadmarkError::Cache(format!("Unknown path {path}")))
        })?;
    }
    let entities = query(&tx)?;
    tx.commit()?;
    let chapters = ids
        .keys()
        .filter(|path| path.starts_with("Chapters/"))
        .count();
    Ok(EditorIndex {
        chapters,
        entities,
        skipped,
    })
}

fn query(db: &Connection) -> Result<Vec<EditorEntity>> {
    let mut entities = BTreeMap::new();
    for row in db
        .prepare("SELECT id,display_name,canonical_name,kind FROM entities")?
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                EditorEntity {
                    name: r.get(1)?,
                    kind: r.get(3)?,
                    key: r.get(2)?,
                    aliases: vec![],
                    links: vec![],
                },
            ))
        })?
    {
        let (id, value) = row?;
        entities.insert(id, value);
    }
    for row in db
        .prepare("SELECT entity_id,alias_display FROM entity_aliases ORDER BY alias_key")?
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get(1)?)))?
    {
        let (id, name) = row?;
        if let Some(entity) = entities.get_mut(&id) {
            entity.aliases.push(name);
        }
    }
    let mut links = db.prepare(
        "SELECT entity_id,path,line,original_text FROM links
         JOIN documents ON documents.id=document_id ORDER BY path,line,links.id",
    )?;
    for row in links.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            Backlink {
                path: r.get(1)?,
                line: r.get(2)?,
                target: r.get(3)?,
            },
        ))
    })? {
        let (id, link) = row?;
        if let Some(entity) = entities.get_mut(&id) {
            entity.links.push(link);
        }
    }
    Ok(entities.into_values().collect())
}
