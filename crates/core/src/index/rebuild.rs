//! Vault scan and orchestration: scan → parse → resolve → write → swap.

use saphyr::{ScalarOwned as Scalar, YamlOwned as Yaml};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

use super::{
    store, CacheStatus, DocumentError, DocumentRecord, Ensured, IndexSnapshot, RebuildReport,
    CACHE_PATH,
};
use crate::corrections::parse_corrections;
use crate::entity::{resolve, DocumentInput};
use crate::error::{Result, ThreadmarkError};
use crate::parser::{extract_links, optional_string, optional_strings, split_frontmatter};

/// Reuses a valid cache, or rebuilds it if missing, empty, corrupt, or incompatible.
///
/// Filesystem permission and database locking errors are returned unchanged.
pub fn ensure(root: impl AsRef<Path>) -> Result<Ensured> {
    let root = root.as_ref();
    match store::read_status(&root.join(CACHE_PATH))? {
        CacheStatus::Valid(meta) => Ok(Ensured::Reused(meta)),
        reason => Ok(Ensured::Rebuilt {
            report: rebuild(root)?,
            reason,
        }),
    }
}

/// Rebuilds `.threadmark/index.sqlite` from the vault's Markdown files.
///
/// Markdown is never modified. The new database is written and validated beside
/// the old one and then swapped in, so an interrupted rebuild leaves the
/// previous cache (or none) in place. Correction conflicts and unparsable
/// documents are reported without aborting the rebuild; I/O and database
/// failures abort it.
pub fn rebuild(root: impl AsRef<Path>) -> Result<RebuildReport> {
    let root = root.as_ref();
    let span = tracing::info_span!("index.rebuild", vault = %root.display());
    let _entered = span.enter();
    tracing::info!("starting index rebuild");
    let cache_dir = root.join(".threadmark");
    fs::create_dir_all(&cache_dir).map_err(|source| ThreadmarkError::IoAt {
        path: cache_dir.clone(),
        source,
    })?;
    crate::ensure_cache_is_ignored(root)?;

    let (snapshot, document_errors) = inspect(root, false)?;
    let target = cache_dir.join("index.sqlite");
    let temporary = cache_dir.join("index.sqlite.tmp");
    remove_if_exists(&temporary)?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0);
    if let Err(error) = store::write_new(&temporary, &snapshot, now) {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }
    // Stale sidecars from the old database must not be applied to the new one.
    for suffix in ["-journal", "-wal", "-shm"] {
        remove_if_exists(&cache_dir.join(format!("index.sqlite{suffix}")))?;
    }
    fs::rename(&temporary, &target).map_err(|source| ThreadmarkError::IoAt {
        path: target.clone(),
        source,
    })?;

    let report = RebuildReport {
        documents: snapshot.documents.len(),
        entities: snapshot.entities.len(),
        links: snapshot.links.len(),
        conflicts: snapshot.conflicts,
        document_errors,
    };
    tracing::info!(
        documents = report.documents,
        entities = report.entities,
        links = report.links,
        conflicts = report.conflicts.len(),
        skipped = report.document_errors.len(),
        "index rebuild finished"
    );
    for error in &report.document_errors {
        tracing::warn!(document = %error.path, "document skipped during indexing");
    }
    Ok(report)
}

fn remove_if_exists(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(ThreadmarkError::IoAt {
            path: path.to_path_buf(),
            source: error,
        }),
        _ => Ok(()),
    }
}

/// Markdown files as `(relative path with '/', absolute path)`, sorted by relative path.
/// Hidden directories (such as `.threadmark` and `.git`) are skipped.
pub(super) fn scan(root: &Path) -> Result<Vec<(String, PathBuf)>> {
    let mut found = BTreeSet::new();
    let walker = WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            entry.depth() == 0 || !entry.file_name().to_string_lossy().starts_with('.')
        });
    for entry in walker {
        let entry = entry.map_err(|error| ThreadmarkError::IoAt {
            path: error.path().unwrap_or(root).to_path_buf(),
            source: error.into(),
        })?;
        let is_markdown = entry.file_type().is_file()
            && entry
                .path()
                .extension()
                .is_some_and(|extension| extension.eq_ignore_ascii_case("md"));
        if is_markdown {
            let relative = entry
                .path()
                .strip_prefix(root)
                .unwrap_or(entry.path())
                .components()
                .map(|part| part.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            found.insert((relative, entry.path().to_path_buf()));
        }
    }
    Ok(found.into_iter().collect())
}

type Parsed = (DocumentRecord, DocumentInput, Vec<String>);

pub(super) fn parse_document(path: &str, content: &str, fingerprint: String) -> Result<Parsed> {
    let content = content.trim_start_matches('\u{feff}');
    let (metadata, body) = split_frontmatter(content)?;
    let (title, tags, frontmatter_json) = match &metadata {
        Some(yaml) => (
            optional_string(yaml, "title")?,
            optional_strings(yaml, "tags")?.unwrap_or_default(),
            Some(yaml_to_json(yaml).to_string()),
        ),
        None => (None, Vec::new(), None),
    };
    let mut input = DocumentInput {
        path: path.to_owned(),
        links: extract_links(content)?,
        corrections: parse_corrections(content)?,
    };
    if input.corrections.is_empty()
        && (path.starts_with("StoryBible/Characters/")
            || path.starts_with("StoryBible/Places/")
            || path.starts_with("StoryBible/Items/"))
    {
        let name = title.clone().unwrap_or_else(|| {
            Path::new(path)
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .replace(['-', '_'], " ")
        });
        let fields = crate::parser::parse_entity_frontmatter(content)
            .ok()
            .flatten()
            .unwrap_or_default();
        input
            .corrections
            .push(crate::corrections::EntityCorrection {
                name,
                aliases: fields.aliases.unwrap_or_default(),
                kind: fields.entity_type.or_else(|| {
                    path.starts_with("StoryBible/Items/")
                        .then_some(crate::entity::EntityKind::Object)
                }),
                ..Default::default()
            });
    }
    let record = DocumentRecord {
        paragraphs: super::search::paragraphs(body),
        input_json: serde_json::to_string(&input)
            .map_err(|e| ThreadmarkError::Cache(e.to_string()))?,
        path: path.to_owned(),
        title,
        frontmatter_json,
        fingerprint,
    };
    Ok((record, input, tags))
}

pub(super) fn yaml_to_json(yaml: &Yaml) -> serde_json::Value {
    use serde_json::Value;
    match yaml {
        Yaml::Representation(text, _, _) => text
            .parse::<f64>()
            .ok()
            .and_then(serde_json::Number::from_f64)
            .map_or_else(|| Value::String(text.clone()), Value::Number),
        Yaml::Value(Scalar::Integer(number)) => Value::from(*number),
        Yaml::Value(Scalar::String(text)) => Value::String(text.clone()),
        Yaml::Value(Scalar::Boolean(flag)) => Value::Bool(*flag),
        Yaml::Sequence(values) => Value::Array(values.iter().map(yaml_to_json).collect()),
        Yaml::Mapping(mapping) => Value::Object(
            mapping
                .iter()
                .filter_map(|(key, value)| match key {
                    Yaml::Value(Scalar::String(key)) => Some((key.clone(), yaml_to_json(value))),
                    _ => None,
                })
                .collect(),
        ),
        _ => Value::Null,
    }
}

/// FNV-1a 64-bit digest as 16 hex digits; for change detection, not security.
pub(super) fn fingerprint(bytes: &[u8]) -> String {
    let hash = bytes.iter().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3)
    });
    format!("{hash:016x}")
}

pub(crate) fn inspect(root: &Path, strict: bool) -> Result<(IndexSnapshot, Vec<DocumentError>)> {
    let mut ids = std::collections::BTreeMap::new();
    let mut snapshot = IndexSnapshot::default();
    let mut inputs = Vec::new();
    let mut document_errors = Vec::new();
    for (relative, absolute) in scan(root)? {
        let bytes = fs::read(&absolute).map_err(|source| ThreadmarkError::IoAt {
            path: absolute.clone(),
            source,
        })?;
        let fingerprint = fingerprint(&bytes);
        let parsed = String::from_utf8(bytes)
            .map_err(|_| ThreadmarkError::Parse("file is not valid UTF-8".into()))
            .and_then(|content| {
                let content = content.trim_start_matches('\u{feff}');
                if strict {
                    use crate::parser;
                    if relative.starts_with("Chapters/") {
                        parser::parse_chapter_frontmatter(content)?;
                    } else if relative.starts_with("StoryBible/") {
                        parser::parse_entity_frontmatter(content)?;
                    }
                    let (navigation, body, _) = parser::navigation_document(content)?;
                    let scenes =
                        if relative.starts_with("Chapters/") && body.contains("<!-- scene:") {
                            crate::manuscript::scenes(body)
                        } else {
                            Vec::new()
                        };
                    for id in navigation
                        .id
                        .into_iter()
                        .chain(scenes.into_iter().filter_map(|s| s.id))
                    {
                        if let Some(previous) = ids.insert(id.clone(), relative.clone()) {
                            return Err(ThreadmarkError::Parse(format!(
                                "duplicate id {id} also in {previous}"
                            )));
                        }
                    }
                }
                parse_document(&relative, content, fingerprint)
            });
        match parsed {
            Ok((record, input, tags)) => {
                snapshot
                    .tags
                    .extend(tags.into_iter().map(|tag| (relative.clone(), tag)));
                snapshot.documents.push(record);
                inputs.push(input);
            }
            Err(ThreadmarkError::Parse(message)) => document_errors.push(DocumentError {
                path: relative,
                message,
            }),
            Err(error) => return Err(error),
        }
    }

    let resolution = resolve(&inputs);
    snapshot.entities = resolution.entities;
    snapshot.links = resolution.links;
    snapshot.conflicts = resolution.conflicts;

    Ok((snapshot, document_errors))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_reports_io_errors_with_the_failing_path() {
        let missing = std::env::temp_dir().join(format!(
            "threadmark-missing-scan-root-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&missing);

        let result = scan(&missing);

        assert!(matches!(
            result,
            Err(ThreadmarkError::IoAt { path, .. }) if path == missing
        ));
    }

    #[test]
    fn yaml_to_json_converts_supported_values_and_ignores_non_string_keys() {
        let mut mapping = saphyr::MappingOwned::new();
        mapping.insert(
            Yaml::Value(Scalar::String("integer".into())),
            Yaml::Value(Scalar::Integer(3)),
        );
        mapping.insert(
            Yaml::Value(Scalar::String("real".into())),
            Yaml::Representation("1.5".into(), saphyr::ScalarStyle::Plain, None),
        );
        mapping.insert(
            Yaml::Value(Scalar::String("non_finite".into())),
            Yaml::Representation(".nan".into(), saphyr::ScalarStyle::Plain, None),
        );
        mapping.insert(
            Yaml::Value(Scalar::String("string".into())),
            Yaml::Value(Scalar::String("text".into())),
        );
        mapping.insert(
            Yaml::Value(Scalar::String("boolean".into())),
            Yaml::Value(Scalar::Boolean(true)),
        );
        mapping.insert(
            Yaml::Value(Scalar::String("array".into())),
            Yaml::Sequence(vec![
                Yaml::Value(Scalar::Integer(1)),
                Yaml::Value(Scalar::Null),
            ]),
        );
        mapping.insert(
            Yaml::Value(Scalar::Integer(9)),
            Yaml::Value(Scalar::Boolean(false)),
        );

        assert_eq!(
            yaml_to_json(&Yaml::Mapping(mapping)),
            serde_json::json!({
                "integer": 3,
                "real": 1.5,
                "non_finite": ".nan",
                "string": "text",
                "boolean": true,
                "array": [1, null]
            })
        );
        assert_eq!(yaml_to_json(&Yaml::BadValue), serde_json::Value::Null);
    }
}
