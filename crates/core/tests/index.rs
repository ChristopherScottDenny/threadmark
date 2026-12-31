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
fn item_aliases_resolve_only_explicit_appearances() {
    let dir = TestDir::new();
    let root = &dir.0;
    Vault::init(root).unwrap();
    write(
        root,
        "StoryBible/Items/Compass.md",
        "---\ntitle: Compass\naliases: [Needle]\ntype: object\n---\n",
    );
    write(root, "Chapters/a.md", "Compass and Needle. [[Needle]]");
    for data in [
        index::refresh_editor(root).unwrap(),
        index::rebuild_editor(root).unwrap(),
    ] {
        let item = &data.entities[0];
        assert_eq!(item.kind, "object");
        assert_eq!(item.name, "Compass");
        assert_eq!(item.appearances.len(), 1);
        assert!(item.appearances[0].linked);
    }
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

use threadmark_core::index::search::{search, Draft, Request};
fn request(query: &str) -> Request {
    Request {
        query: query.into(),
        ..Default::default()
    }
}

#[test]
fn paragraph_search_rebuild_and_refresh() {
    let dir = TestDir::new();
    let root = &dir.0;
    let name = "Chapters/one.md";
    write(root,name,"---\ntags: [Car]\npov: Rosa\n---\n🚪 The **door** slammed. The door slammed.\n\n[[Person|Rosa]] likes [tea](https://hidden.example) and café.\n\nThe door\n\nslammed.");
    write(
        root,
        "Chapters/two.md",
        "---\ntags: [Carpet]\n---\nThe door slammed.",
    );
    index::ensure(root).unwrap();
    let q = request("tag: Car AND “door slammed”");
    let hits = search(root, &q).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].passages.len(), 1);
    assert_eq!(hits[0].passages[0].ranges, [(7, 19), (25, 37)]);
    for word in [
        "Person",
        "hidden.example",
        "tags:Carpet AND \"door slammed.\" AND missing",
        "\"door slammed. Rosa\"",
    ] {
        assert!(search(root, &request(word)).unwrap().is_empty(), "{word}");
    }
    for word in [
        "\"Rosa likes tea\"",
        "CAFÉ",
        "fé.",
        "\"door slamed\"~ AND tag:Car",
        "(tag:Car OR tag:Boat) NOT pov:Jay",
        "tag:Car AND or",
    ] {
        assert_eq!(search(root, &request(word)).unwrap().len(), 1, "{word}");
    }
    let mut exact = request("Door");
    exact.case_sensitive = true;
    assert!(search(root, &exact).unwrap().is_empty());
    let mut whole = request("oor");
    whole.whole_word = true;
    assert!(search(root, &whole).unwrap().is_empty());
    let db = rusqlite::Connection::open(root.join(index::CACHE_PATH)).unwrap();
    db.execute("UPDATE meta SET value='3' WHERE key='schema_version'", [])
        .unwrap();
    drop(db);
    assert!(matches!(
        index::ensure(root).unwrap(),
        Ensured::Rebuilt { .. }
    ));
    assert_eq!(hits, search(root, &q).unwrap());
    write(root, name, "Changed paragraph");
    fs::rename(root.join("Chapters/two.md"), root.join("Chapters/three.md")).unwrap();
    index::refresh_editor(root).unwrap();
    assert!(search(root, &q).unwrap().is_empty());
    assert_eq!(
        search(root, &request("door")).unwrap()[0].path,
        "Chapters/three.md"
    );
    let changed = search(root, &request("changed")).unwrap();
    assert_eq!(changed.len(), 1);
    index::rebuild(root).unwrap();
    assert_eq!(changed, search(root, &request("changed")).unwrap());
    fs::remove_file(root.join(name)).unwrap();
    index::refresh_editor(root).unwrap();
    assert!(search(root, &request("changed")).unwrap().is_empty());
}

#[test]
fn live_search_overrides_saved_rows_without_persisting() {
    let dir = TestDir::new();
    let root = &dir.0;
    write(root, "Chapters/a.md", "old");
    write(root, "StoryBible/b.md", "old");
    index::refresh_editor(root).unwrap();
    let mut q = request("old");
    q.drafts = ["Chapters/a.md", "StoryBible/b.md"]
        .map(|path| Draft {
            path: path.into(),
            frontmatter: "tags: [Car]".into(),
            body: "new".into(),
        })
        .into();
    assert!(search(root, &q).unwrap().is_empty());
    q.query = "tag:Car AND new".into();
    assert_eq!(search(root, &q).unwrap().len(), 2);
    q.scope = "StoryBible/".into();
    assert_eq!(search(root, &q).unwrap().len(), 1);
    assert_eq!(search(root, &request("old")).unwrap().len(), 2);
    for invalid in ["tag:", "(door", "door AND", "\"open"] {
        assert!(search(root, &request(invalid)).is_err());
    }
}

#[test]
fn search_replaces_live_results_after_save_and_external_reload() {
    let dir = TestDir::new();
    let root = &dir.0;
    let path = "Chapters/a.md";
    write(root, path, "Quiet night");
    index::refresh_editor(root).unwrap();
    let mut q = request("tag:Car AND sunrise");
    q.drafts.push(Draft {
        path: path.into(),
        frontmatter: "tags: [Car]".into(),
        body: "Saved **sunrise**".into(),
    });
    let live = search(root, &q).unwrap();
    assert_eq!(live.len(), 1);
    assert_eq!(live[0].passages[0].ranges, [(6, 13)]);
    q.drafts.clear();
    assert!(search(root, &q).unwrap().is_empty());
    write(root, path, "---\ntags: [Car]\n---\nSaved **sunrise**");
    index::refresh_editor(root).unwrap();
    assert_eq!(search(root, &q).unwrap(), live);
    write(root, path, "---\ntags: [Train]\n---\nLater sunrise");
    index::refresh_editor(root).unwrap();
    assert!(search(root, &q).unwrap().is_empty());
    let changed = search(root, &request("tag:Train AND sunrise")).unwrap();
    assert_eq!(changed.len(), 1);
    assert_eq!(changed[0].passages[0].text, "Later sunrise");
}

#[test]
fn search_handles_missing_cache_and_recovers_after_rebuild() {
    let dir = TestDir::new();
    let root = &dir.0;
    write(root, "Chapters/a.md", "---\ntags: [Car]\n---\nRain");
    assert!(search(root, &request("  ")).unwrap().is_empty());
    let query = request("(tag:Car OR snow) AND NOT sun");
    assert!(search(root, &query).is_err());
    assert!(!root.join(index::CACHE_PATH).exists());
    index::rebuild(root).unwrap();
    let rows = search(root, &query).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].path, "Chapters/a.md");
    assert!(rows[0].passages.is_empty());
}

#[test]
fn fuzzy_search_marks_only_approximate_ranges_in_saved_and_live_text() {
    let dir = TestDir::new();
    let root = &dir.0;
    let path = "Chapters/a.md";
    write(root, path, "---\ntags: [Car]\n---\n🌙 cafe café cafe cart");
    index::refresh_editor(root).unwrap();
    let mut q = request("tag:Car AND café~");
    let rows = search(root, &q).unwrap();
    let p = &rows[0].passages[0];
    assert_eq!(p.ranges, [(3, 7), (8, 12), (13, 17)]);
    assert_eq!(p.approximate, [0, 2]);
    q.drafts.push(Draft {
        path: path.into(),
        frontmatter: "tags: [Car]".into(),
        body: "door slamed. door slammed. door almost slammed.".into(),
    });
    q.query = "tag:Car AND “door slammed”~".into();
    let rows = search(root, &q).unwrap();
    assert_eq!(rows[0].passages[0].ranges, [(0, 11), (13, 25)]);
    assert_eq!(rows[0].passages[0].approximate, [0]);
    q.query = "tag:Cat AND “door slammed”~".into();
    assert!(search(root, &q).unwrap().is_empty());
}

#[test]
#[ignore = "manual scene validation timings"]
fn benchmark_scene_validation() {
    let dir = TestDir::new();
    let prose = "The door slammed as she ran down the stairs into the garden.\n\n".repeat(20);
    for n in 1..=100 {
        let mut body = format!("---\ntitle: Chapter {n}\nposition: {n}\n---\n\n");
        for scene in 0..5 {
            if scene > 0 {
                body.push_str("---\n\n");
            }
            let id = format!("00000000-0000-4000-8000-{:012}", n * 5 + scene);
            body.push_str(&format!(
                "<!-- scene: Title: Arrival | ID: {id} -->\n\n{prose}"
            ));
        }
        write(&dir.0, &format!("Chapters/{n}.md"), &body);
    }
    let start = std::time::Instant::now();
    for _ in 0..10 {
        let report = index::validate(&dir.0).unwrap();
        assert!(
            report.document_errors.is_empty(),
            "{:?}",
            report.document_errors
        );
        assert_eq!(report.documents, 100);
    }
    eprintln!("500 scenes validation: {:?}", start.elapsed() / 10);
}

#[test]
#[ignore = "manual search timings"]
fn benchmark_vault_search() {
    use std::time::Instant;
    let dir = TestDir::new();
    let root = &dir.0;
    let chapter = "The door slammed as she ran down the stairs into the garden.\n\n".repeat(100);
    for n in 0..100 {
        write(root, &format!("Chapters/{n}.md"), &chapter);
    }
    let start = Instant::now();
    index::rebuild(root).unwrap();
    let rebuild = start.elapsed();
    index::refresh_editor(root).unwrap();
    write(root, "Chapters/1.md", &format!("{chapter}\nEnd."));
    let start = Instant::now();
    index::refresh_editor(root).unwrap();
    let refresh = start.elapsed();
    eprintln!("rebuild {rebuild:?}, refresh {refresh:?}");
    for query in ["door", "door~", "slamed~", "“door slamed”~"] {
        let start = Instant::now();
        for _ in 0..10 {
            assert_eq!(search(root, &request(query)).unwrap().len(), 100);
        }
        eprintln!("{query}: {:?}", start.elapsed() / 10);
    }
}

#[test]
fn search_uses_visible_captions_and_literal_punctuation() {
    let dir = TestDir::new();
    write(
        &dir.0,
        "Chapters/scene.md",
        r#"[[Ada#private]] met [[Location| The Harbor ]] and said "go!"."#,
    );
    index::refresh_editor(&dir.0).unwrap();
    let rows = search(&dir.0, &request(r#""Ada met The Harbor" AND "\"go!\"""#)).unwrap();
    assert_eq!(
        rows[0].passages[0].text,
        r#"Ada met The Harbor and said "go!"."#
    );
    assert!(search(&dir.0, &request("private OR Location"))
        .unwrap()
        .is_empty());
}

#[test]
fn search_saved_and_live_property_semantics() {
    let dir = TestDir::new();
    let root = &dir.0;
    let path = "Chapters/a.md";
    let yaml = r#"title: "A Rainy Day"
tags: [Car, Car, CAR]
pov: "Éva Stone"
status: final
location: [Québec, Québec, Paris]
count: 12
finished: true
empty: null
blank: ""
"custom field": "O'Brien: 100%"
"a.b": [42, false]
nested: {name: test}"#;
    let body = "The door slammed. AND OR NOT";
    let source = format!("---\n{yaml}\n---\n{body}");
    write(root, path, &source);
    write(
        root,
        "StoryBible/Characters/b.md",
        "---\ntags: [Carpet, Truck]\nstatus: draft\n---\nThe door slammed.",
    );
    write(root, "Chapters/plain.md", "No metadata");
    index::refresh_editor(root).unwrap();
    for query in [
        "tag: Car AND “door slammed”",
        "(tag:Car OR tag:Truck) AND NOT status:draft",
        "title:\"A Rainy Day\" pov: “ÉVA STONE”",
        "location:québec AND path:chapters/",
        "finished:TRUE count:12",
        r#"blank:"""#,
        r#""custom field":"O'Brien: 100%""#,
        "a.b:42 a.b:false",
        r#""AND" AND "OR" AND "NOT""#,
        "tag:car slammd~",
        "tag:car “door slamed”~",
    ] {
        let mut q = request(query);
        let saved = search(root, &q).unwrap();
        assert_eq!(saved.len(), 1, "{query}");
        assert_eq!(saved[0].path, path);
        q.drafts.push(Draft {
            path: path.into(),
            frontmatter: yaml.into(),
            body: body.into(),
        });
        assert_eq!(search(root, &q).unwrap(), saved, "{query}");
    }
    for query in [
        "tag:Ca",
        "count:012",
        "empty:null",
        "nested:test",
        "Pov:Éva",
        "missing:false",
        "location:Qué",
        "finished:1",
        r#"tag:"' OR 1=1 --""#,
    ] {
        assert!(search(root, &request(query)).unwrap().is_empty(), "{query}");
    }
    assert_eq!(search(root, &request("NOT status:draft")).unwrap().len(), 2);
    assert_eq!(
        search(root, &request("path:StoryBible/ tag:Truck"))
            .unwrap()
            .len(),
        1
    );
    assert_eq!(fs::read_to_string(root.join(path)).unwrap(), source);
    write(root, path, "---\ntags: [Boat]\n---\nUpdated");
    index::refresh_editor(root).unwrap();
    assert!(search(root, &request("tag:Car")).unwrap().is_empty());
    assert_eq!(search(root, &request("tag:Boat")).unwrap().len(), 1);
}

#[test]
fn indexed_fuzzy_candidates_agree_with_unfiltered_live_scan() {
    let dir = TestDir::new();
    let root = &dir.0;
    let path = "Chapters/edits.md";
    let mut paragraphs = vec![
        "door slammed".to_owned(),
        "door slamed".into(),
        "door almost slammed".into(),
        "slammed door".into(),
        "CAFÉ café".into(),
        "the".into(),
        "abcdef".into(),
    ];
    for term in ["silver", "waterfront", "door slammed"] {
        for i in 0..term.len() {
            for replacement in ["", "x", "é", "xy"] {
                paragraphs.push(format!("{}{}{}", &term[..i], replacement, &term[i + 1..]));
            }
        }
    }
    let body = paragraphs.join("\n\n");
    write(root, path, &body);
    index::refresh_editor(root).unwrap();
    for query in [
        "silver~",
        "waterfront~",
        "“door slammed”~",
        "café~",
        "the~",
        "abcde~",
        "silver~ OR waterfront~",
    ] {
        let mut q = request(query);
        let indexed = search(root, &q).unwrap();
        q.drafts.push(Draft {
            path: path.into(),
            frontmatter: String::new(),
            body: body.clone(),
        });
        assert_eq!(indexed, search(root, &q).unwrap(), "{query}");
    }
}

#[test]
#[ignore = "manual fuzzy vocabulary and candidate timings"]
fn benchmark_fuzzy_vocabulary() {
    use std::{collections::BTreeSet, time::Instant};
    let dir = TestDir::new();
    let root = &dir.0;
    for chapter in 0..100 {
        let body: String = (0..100)
            .map(|p| {
                let n = chapter * 100 + p;
                let word = match n % 100 {
                    0 => "slammed",
                    1 => "slimed",
                    2 => "slamed",
                    3 => "shamed",
                    _ => "closed",
                };
                format!(
                    "Behind the door {word} a traveler numbered traveler{n:05} with a lantern.\n\n"
                )
            })
            .collect();
        write(root, &format!("Chapters/{chapter}.md"), &body);
    }
    index::refresh_editor(root).unwrap();
    let db = rusqlite::Connection::open(root.join(index::CACHE_PATH)).unwrap();
    let mut vocabulary = BTreeSet::new();
    let mut stmt = db.prepare("SELECT body FROM paragraphs").unwrap();
    for text in stmt.query_map([], |row| row.get::<_, String>(0)).unwrap() {
        vocabulary.extend(
            text.unwrap()
                .split_whitespace()
                .map(|w| w.trim_end_matches('.').to_lowercase()),
        );
    }
    for term in ["door", "slamed", "traveler00001"] {
        let q = request(&format!("{term}~"));
        let start = Instant::now();
        let mut hits = vec![];
        for _ in 0..10 {
            hits = search(root, &q).unwrap();
        }
        let elapsed = start.elapsed() / 10;
        let mut expanded = BTreeSet::new();
        for p in hits.iter().flat_map(|row| &row.passages) {
            for &(a, b) in &p.ranges {
                expanded.insert(&p.text[a..b]);
            }
        }
        eprintln!(
            "{term}: {} distinct matches from {} indexed words in {elapsed:?}",
            expanded.len(),
            vocabulary.len()
        );
    }
}
