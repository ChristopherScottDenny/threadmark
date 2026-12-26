#![allow(missing_docs)]

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use threadmark_core::corrections::ConflictField;
use threadmark_core::error::ThreadmarkError;
use threadmark_core::index::{self, CacheStatus, Ensured};
use threadmark_core::Vault;

static NEXT: AtomicU64 = AtomicU64::new(0);

struct TestDir(PathBuf);

impl TestDir {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "threadmark-index-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl Drop for TestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn write(root: &Path, relative: &str, content: &str) {
    let path = root.join(relative);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, content).unwrap();
}

fn sample_vault() -> TestDir {
    let dir = TestDir::new();
    Vault::init(&dir.0).unwrap();
    write(
        &dir.0,
        "Chapters/01.md",
        "---\ntitle: The Arrival\npov: \"[[Elena Rostova]]\"\ntags: [act-1]\n---\nElena met [[elena  rostova]] at [[Blackwood Harbor]]. [[Vance]] waited.\n",
    );
    write(
        &dir.0,
        "StoryBible/Characters/elena.md",
        "---\nentities:\n  - name: Elena Rostova\n    type: person\n    display_name: Elena Rostova\n    aliases: [Elena]\n---\nSheet [[Elena]].\n",
    );
    dir
}

fn count(root: &Path, sql: &str) -> i64 {
    let conn = rusqlite::Connection::open(root.join(".threadmark/index.sqlite")).unwrap();
    conn.query_row(sql, [], |row| row.get(0)).unwrap()
}

fn markdown_files(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    let mut files = Vec::new();
    for dir in ["Chapters", "StoryBible/Characters"] {
        let mut entries: Vec<_> = fs::read_dir(root.join(dir))
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();
        entries.sort();
        files.extend(entries.into_iter().map(|path| {
            let bytes = fs::read(&path).unwrap();
            (path, bytes)
        }));
    }
    files
}

#[test]
fn rebuild_populates_cache_without_touching_markdown() {
    let dir = sample_vault();
    let before = markdown_files(&dir.0);
    let report = index::rebuild(&dir.0).unwrap();
    assert_eq!(markdown_files(&dir.0), before);

    assert_eq!(report.documents, 2);
    assert_eq!(report.entities, 3); // elena rostova, blackwood harbor, vance
    assert!(report.conflicts.is_empty() && report.document_errors.is_empty());
    assert_eq!(count(&dir.0, "SELECT COUNT(*) FROM links"), 5);
    assert_eq!(
        count(
            &dir.0,
            "SELECT COUNT(*) FROM entities WHERE kind = 'person' AND kind_source = 'correction'"
        ),
        1
    );
    assert_eq!(count(&dir.0, "SELECT COUNT(*) FROM tags"), 1);
    assert!(matches!(
        index::status(&dir.0).unwrap(),
        CacheStatus::Valid(_)
    ));
}

#[test]
fn rebuilds_are_logically_identical() {
    let dir = sample_vault();
    index::rebuild(&dir.0).unwrap();
    let first = index::logical_dump(&dir.0).unwrap();
    fs::remove_file(dir.0.join(".threadmark/index.sqlite")).unwrap();
    index::rebuild(&dir.0).unwrap();
    assert_eq!(first, index::logical_dump(&dir.0).unwrap());
}

#[test]
fn ensure_recovers_missing_empty_corrupt_and_incompatible() {
    let dir = sample_vault();
    let cache = dir.0.join(".threadmark/index.sqlite");

    assert!(matches!(
        index::ensure(&dir.0).unwrap(),
        Ensured::Rebuilt {
            reason: CacheStatus::Missing,
            ..
        }
    ));
    assert!(matches!(index::ensure(&dir.0).unwrap(), Ensured::Reused(_)));

    fs::write(&cache, b"").unwrap();
    assert!(matches!(
        index::ensure(&dir.0).unwrap(),
        Ensured::Rebuilt {
            reason: CacheStatus::Empty,
            ..
        }
    ));

    fs::write(&cache, vec![b'x'; 4096]).unwrap();
    assert!(matches!(
        index::ensure(&dir.0).unwrap(),
        Ensured::Rebuilt {
            reason: CacheStatus::Corrupt(_),
            ..
        }
    ));

    let conn = rusqlite::Connection::open(&cache).unwrap();
    conn.execute(
        "UPDATE meta SET value = '999' WHERE key = 'schema_version'",
        [],
    )
    .unwrap();
    drop(conn);
    assert!(matches!(
        index::ensure(&dir.0).unwrap(),
        Ensured::Rebuilt {
            reason: CacheStatus::Incompatible(_),
            ..
        }
    ));
    assert!(matches!(
        index::status(&dir.0).unwrap(),
        CacheStatus::Valid(_)
    ));
}

#[test]
fn locked_cache_is_an_error_not_corruption() {
    let dir = sample_vault();
    index::rebuild(&dir.0).unwrap();
    let cache = dir.0.join(".threadmark/index.sqlite");
    let conn = rusqlite::Connection::open(&cache).unwrap();
    conn.execute_batch("BEGIN EXCLUSIVE").unwrap();
    let result = index::status(&dir.0);
    assert!(matches!(result, Err(ThreadmarkError::Db(_))), "{result:?}");
    drop(conn);
    assert!(matches!(
        index::status(&dir.0).unwrap(),
        CacheStatus::Valid(_)
    ));
}

#[test]
fn conflicts_are_reported_while_other_entities_are_indexed() {
    let dir = sample_vault();
    write(
        &dir.0,
        "StoryBible/a.md",
        "---\nentities:\n  - {name: Vance, type: person}\n---\n",
    );
    write(
        &dir.0,
        "StoryBible/b.md",
        "---\nentities:\n  - {name: VANCE, type: place}\n---\n",
    );
    write(&dir.0, "Chapters/bad.md", "---\ntitle: [unclosed\n---\n");

    let report = index::rebuild(&dir.0).unwrap();
    assert_eq!(report.conflicts.len(), 1);
    assert_eq!(report.conflicts[0].field, ConflictField::Kind);
    let paths: Vec<_> = report.conflicts[0]
        .claims
        .iter()
        .map(|claim| claim.path.as_str())
        .collect();
    assert_eq!(paths, ["StoryBible/a.md", "StoryBible/b.md"]);
    assert_eq!(report.document_errors.len(), 1);
    assert_eq!(report.document_errors[0].path, "Chapters/bad.md");
    assert_eq!(
        count(
            &dir.0,
            "SELECT COUNT(*) FROM entities WHERE kind = 'unknown' AND canonical_name = 'vance'"
        ),
        1
    );
    assert_eq!(
        count(
            &dir.0,
            "SELECT COUNT(*) FROM entities WHERE kind = 'person'"
        ),
        1
    );
    assert_eq!(count(&dir.0, "SELECT COUNT(*) FROM conflicts"), 2);
}

#[test]
fn cache_is_git_ignored_and_hidden_dirs_are_skipped() {
    let dir = TestDir::new();
    write(&dir.0, "note.md", "[[A]]");
    write(&dir.0, "notes.txt", "[[Ignored]]");
    write(&dir.0, "upper.MD", "[[Uppercase extension]]");
    write(&dir.0, ".hidden/x.md", "[[Hidden]]");
    let report = index::rebuild(&dir.0).unwrap();
    assert_eq!(report.documents, 2);
    assert_eq!(report.entities, 2);
    let gitignore = fs::read_to_string(dir.0.join(".gitignore")).unwrap();
    assert!(gitignore.contains("/.threadmark/"));
}

#[test]
fn rebuild_reports_invalid_utf8_without_dropping_valid_documents() {
    let dir = sample_vault();
    fs::write(dir.0.join("Chapters/invalid.md"), [0xff, 0xfe]).unwrap();

    let report = index::rebuild(&dir.0).unwrap();

    assert_eq!(report.documents, 2);
    assert_eq!(report.document_errors.len(), 1);
    assert_eq!(report.document_errors[0].path, "Chapters/invalid.md");
    assert_eq!(report.document_errors[0].message, "file is not valid UTF-8");
}

#[test]
fn rebuild_returns_path_aware_error_when_cache_directory_cannot_be_created() {
    let dir = TestDir::new();
    let cache_dir = dir.0.join(".threadmark");
    fs::write(&cache_dir, "blocks cache directory").unwrap();

    let result = index::rebuild(&dir.0);

    assert!(matches!(
        result,
        Err(ThreadmarkError::IoAt { path, .. }) if path == cache_dir
    ));
}

#[test]
fn rebuild_removes_stale_sqlite_sidecars() {
    let dir = sample_vault();
    index::rebuild(&dir.0).unwrap();
    fs::remove_file(dir.0.join(".threadmark/index.sqlite")).unwrap();
    for suffix in ["-journal", "-wal", "-shm"] {
        fs::write(
            dir.0.join(format!(".threadmark/index.sqlite{suffix}")),
            "stale sidecar",
        )
        .unwrap();
    }

    index::rebuild(&dir.0).unwrap();

    for suffix in ["-journal", "-wal", "-shm"] {
        assert!(!dir
            .0
            .join(format!(".threadmark/index.sqlite{suffix}"))
            .exists());
    }
    assert!(matches!(
        index::status(&dir.0).unwrap(),
        CacheStatus::Valid(_)
    ));
}

#[test]
fn rebuild_returns_path_aware_error_for_an_invalid_temporary_cache() {
    let dir = sample_vault();
    let temporary = dir.0.join(".threadmark/index.sqlite.tmp");
    fs::create_dir(&temporary).unwrap();

    let result = index::rebuild(&dir.0);

    assert!(matches!(
        result,
        Err(ThreadmarkError::IoAt { path, .. }) if path == temporary
    ));
}

#[test]
fn rebuild_reports_cache_swap_failure_with_target_path() {
    let dir = sample_vault();
    let target = dir.0.join(".threadmark/index.sqlite");
    fs::create_dir(&target).unwrap();

    let result = index::rebuild(&dir.0);

    assert!(matches!(
        result,
        Err(ThreadmarkError::IoAt { path, .. }) if path == target
    ));
}

#[test]
fn editor_refresh_resolves_unchanged_links_and_removes_deleted_documents() {
    let dir = TestDir::new();
    let root = &dir.0;
    write(root, "Chapters/a.md", "Intro\n\n[[El]]");
    write(
        root,
        "StoryBible/Characters/elena.md",
        "---\ntitle: Elena\naliases: [El]\n---\n",
    );
    let first = index::refresh_editor(root).unwrap();
    assert_eq!(first.entities.len(), 1);
    assert_eq!(first.entities[0].name, "Elena");
    assert_eq!(first.entities[0].links[0].line, Some(3));
    write(
        root,
        "StoryBible/Characters/elena.md",
        "---\ntitle: Elena\naliases: [Ellie]\n---\n",
    );
    assert_eq!(index::refresh_editor(root).unwrap().entities.len(), 2);
    fs::rename(root.join("Chapters/a.md"), root.join("Chapters/b.md")).unwrap();
    let updated = index::refresh_editor(root).unwrap();
    assert_eq!(updated.entities[0].links[0].path, "Chapters/b.md");
    index::rebuild(root).unwrap();
    assert_eq!(
        serde_json::to_value(updated).unwrap(),
        serde_json::to_value(index::refresh_editor(root).unwrap()).unwrap()
    );
    fs::remove_file(root.join("Chapters/b.md")).unwrap();
    assert!(index::refresh_editor(root).unwrap().entities[0]
        .links
        .is_empty());
}

#[test]
fn editor_recovers_and_keeps_links_on_prose_only_saves() {
    let dir = TestDir::new();
    let root = &dir.0;
    write(root, index::CACHE_PATH, "broken");
    write(root, "Chapters/a.md", "Hello [[Ada]]");
    let initial = index::refresh_editor(root).unwrap();
    assert_eq!(initial.entities[0].links[0].line, Some(1));
    write(root, "Chapters/a.md", "Goodbye [[Ada]]");
    let saved = index::refresh_editor(root).unwrap();
    assert_eq!(saved.entities[0].links.len(), 1);
    write(root, "Chapters/a.md", "---\ntitle: [bad\n---\n");
    let invalid = index::refresh_editor(root).unwrap();
    assert_eq!(invalid.skipped, ["Chapters/a.md"]);
    assert!(invalid.entities.is_empty());
}

#[test]
fn appearances_track_saved_scenes_aliases_and_prose_edits() {
    let dir = TestDir::new();
    let root = &dir.0;
    Vault::init(root).unwrap();
    let sheet = "StoryBible/Characters/ada.md";
    let chapter = "Chapters/a.md";
    write(
        root,
        sheet,
        "---\ntitle: Ada Lovelace\naliases: [Countess]\ntype: person\n---\n",
    );
    write(root, chapter, "---\npov: '[[Countess]]'\n---\nCountess met [[Ada Lovelace|Countess]]. Countess.\n\n---\n\n**Countess** and `Countess`.");
    for data in [
        index::refresh_editor(root).unwrap(),
        index::rebuild_editor(root).unwrap(),
    ] {
        let hits = &data.entities[0].appearances;
        assert_eq!(hits.len(), 4, "{hits:?}");
        assert_eq!((hits[0].line, hits[0].scene), (4, 1));
        assert!(hits[1].linked);
        assert_eq!(hits[1].text, "[[Ada Lovelace|Countess]]");
        assert_eq!(hits[2].ordinal, 1);
        assert_eq!((hits[3].scene, hits[3].ordinal), (2, 0));
    }
    write(root, chapter, "Countess.");
    assert_eq!(
        index::refresh_editor(root).unwrap().entities[0]
            .appearances
            .len(),
        1
    );
    write(root, chapter, "Countess. Countess.");
    assert_eq!(
        index::refresh_editor(root).unwrap().entities[0]
            .appearances
            .len(),
        2
    );
    write(root, sheet, "---\ntitle: Ada Lovelace\n---\n");
    assert!(index::refresh_editor(root).unwrap().entities[0]
        .appearances
        .is_empty());
    write(root, chapter, "Ada Lovelace");
    assert_eq!(
        index::refresh_editor(root).unwrap().entities[0]
            .appearances
            .len(),
        1
    );
    fs::remove_file(root.join(chapter)).unwrap();
    assert!(index::refresh_editor(root).unwrap().entities[0]
        .appearances
        .is_empty());
}
