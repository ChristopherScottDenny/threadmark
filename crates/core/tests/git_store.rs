//! Integration tests for vault-local Git history operations.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

use git2::{Repository, Status};
use threadmark_core::git_store::{FileChangeKind, GitStore};

static NEXT_TEMP_DIR: AtomicU64 = AtomicU64::new(0);

struct TestDir(PathBuf);

impl TestDir {
    fn new() -> Self {
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let sequence = NEXT_TEMP_DIR.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "threadmark-git-store-{}-{timestamp}-{sequence}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("create test directory");
        Self(path)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn configure_identity(root: &Path) {
    let repository = Repository::open(root).expect("open initialized Git repository");
    let mut config = repository.config().expect("read Git config");
    config
        .set_str("user.name", "Threadmark Tests")
        .expect("set test name");
    config
        .set_str("user.email", "threadmark-tests@example.invalid")
        .expect("set test email");
}

#[test]
fn initializes_and_reopens_repository_at_vault_root() {
    let temp = TestDir::new();
    let root = temp.path().join("vault");

    let store = GitStore::open(&root).expect("initialize repository");
    assert_eq!(store.root(), fs::canonicalize(&root).unwrap());
    drop(store);

    let reopened = GitStore::open(&root).expect("reopen existing repository");
    assert_eq!(reopened.root(), fs::canonicalize(&root).unwrap());
}

#[test]
fn reports_added_modified_and_deleted_files_but_omits_cache() {
    let temp = TestDir::new();
    let root = temp.path().join("vault");
    let store = GitStore::open(&root).expect("initialize repository");
    configure_identity(&root);

    fs::create_dir_all(root.join("Chapters")).expect("create chapter directory");
    fs::write(root.join("Chapters/old.md"), "one two").expect("write initial chapter");
    fs::write(root.join("Chapters/deleted.md"), "gone").expect("write second chapter");
    store.snapshot("initial").expect("create initial snapshot");
    fs::write(root.join("Chapters/old.md"), "one two three").expect("modify chapter");
    fs::remove_file(root.join("Chapters/deleted.md")).expect("delete chapter");
    fs::write(root.join("Chapters/new.md"), "new words").expect("add chapter");
    fs::create_dir_all(root.join(".threadmark")).expect("create cache directory");
    fs::write(root.join(".threadmark/index.sqlite"), "cache").expect("write cache");

    let status = store.status().expect("read status");
    assert_eq!(status.len(), 3);
    assert!(status
        .iter()
        .any(|entry| entry.path == "Chapters/old.md" && entry.kind == FileChangeKind::Modified));
    assert!(status
        .iter()
        .any(|entry| entry.path == "Chapters/deleted.md" && entry.kind == FileChangeKind::Deleted));
    assert!(status
        .iter()
        .any(|entry| entry.path == "Chapters/new.md" && entry.kind == FileChangeKind::Added));
    assert!(status
        .iter()
        .all(|entry| !entry.path.starts_with(".threadmark/")));
}

#[test]
fn word_diffs_use_markdown_word_counts_and_ignore_frontmatter_and_cache() {
    let temp = TestDir::new();
    let root = temp.path().join("vault");
    let store = GitStore::open(&root).expect("initialize repository");
    configure_identity(&root);
    fs::create_dir_all(root.join("Chapters")).expect("create chapter directory");
    fs::write(
        root.join("Chapters/chapter.md"),
        "---\ntitle: Hidden words\n---\nThe old scene.",
    )
    .expect("write initial chapter");
    store.snapshot("initial").expect("create initial snapshot");

    fs::write(
        root.join("Chapters/chapter.md"),
        "---\ntitle: Different hidden metadata\n---\nThe new scene begins now.",
    )
    .expect("update chapter");
    fs::create_dir_all(root.join(".threadmark")).expect("create cache directory");
    fs::write(root.join(".threadmark/index.md"), "ignored cache prose").expect("write cache");

    let diffs = store.word_diffs().expect("calculate word diffs");
    assert_eq!(diffs.len(), 1);
    assert_eq!(diffs[0].path, "Chapters/chapter.md");
    assert_eq!(diffs[0].added_words, 2);
    assert_eq!(diffs[0].deleted_words, 0);
}

#[test]
fn snapshot_commits_vault_content_without_cache_files() {
    let temp = TestDir::new();
    let root = temp.path().join("vault");
    let store = GitStore::open(&root).expect("initialize repository");
    configure_identity(&root);
    fs::create_dir_all(root.join("Chapters")).expect("create chapter directory");
    fs::create_dir_all(root.join(".threadmark")).expect("create cache directory");
    fs::write(root.join("Chapters/chapter.md"), "A scene.").expect("write chapter");
    fs::write(root.join(".threadmark/index.sqlite"), "cache data").expect("write cache");

    let commit_id = store.snapshot("Save scene").expect("create snapshot");
    let repository = Repository::open(&root).expect("open repository");
    let commit = repository.find_commit(commit_id).expect("find snapshot");
    let tree = commit.tree().expect("read snapshot tree");

    assert!(tree.get_path(Path::new("Chapters/chapter.md")).is_ok());
    assert!(tree
        .get_path(Path::new(".threadmark/index.sqlite"))
        .is_err());
    assert_eq!(
        repository
            .status_file(Path::new(".threadmark/index.sqlite"))
            .unwrap(),
        Status::WT_NEW
    );
}
