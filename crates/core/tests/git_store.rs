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

#[test]
fn file_history_skips_unrelated_snapshots_and_reads_exact_versions(
) -> Result<(), Box<dyn std::error::Error>> {
    let tmp = TestDir::new();
    let root = tmp.path();
    let path = Path::new("scene.md");
    assert!(GitStore::open_existing(root).is_err());
    assert!(!root.join(".git").exists());
    let git = GitStore::open(root)?;
    configure_identity(root);
    assert!(git.file_history(path)?.is_empty());
    fs::write(root.join("other.md"), "Other")?;
    let before = git.snapshot("Before")?;
    fs::write(root.join(path), "First")?;
    let first = git.snapshot("First")?;
    fs::write(root.join(path), "Second")?;
    git.snapshot("Second")?;
    fs::write(root.join("other.md"), "Changed")?;
    let latest = git.snapshot("Latest")?;
    let store = GitStore::open_existing(root)?;
    assert_eq!(
        store.file_history(path)?,
        vec![
            (latest.to_string(), "Latest".into()),
            (first.to_string(), "First".into())
        ]
    );
    assert_eq!(store.historical_file(path, &first.to_string())?, "First");
    assert_eq!(store.historical_file(path, &latest.to_string())?, "Second");
    assert!(store.historical_file(path, &before.to_string()).is_err());
    Ok(())
}

#[test]
fn writer_revisions_are_local_scoped_and_checked() -> Result<(), Box<dyn std::error::Error>> {
    let tmp = TestDir::new();
    let root = tmp.path();
    let git = GitStore::open(root)?;
    configure_identity(root);
    fs::create_dir(root.join("Chapters"))?;
    fs::create_dir(root.join(".threadmark"))?;
    fs::write(root.join(".threadmark/index.sqlite"), "cache")?;
    fs::write(root.join("private.txt"), "private")?;
    let path = Path::new("Chapters/arrival.md");
    fs::write(root.join(path), "Before")?;
    let first = git.preview_revision()?;
    assert_eq!(first.files.len(), 1);
    let blob = git2::Oid::hash_object(git2::ObjectType::Blob, b"Before")?;
    assert!(!Repository::open(root)?.odb()?.exists(blob));
    assert_eq!(first.files[0].change, "New");
    assert!(git.save_revision(&first.token, " ").is_err());
    assert!(Repository::open(root)?.index()?.is_empty());
    let id = git.save_revision(&first.token, "First draft")?;
    assert_eq!(git.historical_file(path, &id.to_string())?, "Before");
    assert!(git
        .historical_file(Path::new("private.txt"), &id.to_string())
        .is_err());
    let empty = git.preview_revision()?;
    assert!(empty.files.is_empty());
    assert!(git.save_revision(&empty.token, "Empty").is_err());
    fs::write(root.join(path), "After")?;
    let edit = git.preview_revision()?;
    assert_eq!(edit.files[0].change, "Edited");
    fs::write(root.join(path), "After again")?;
    assert!(git.save_revision(&edit.token, "Stale").is_err());
    let id = git.save_revision(
        &git.preview_revision()?.token,
        "Rewrote the opening\n\nAdded tension.",
    )?;
    let repo = Repository::open(root)?;
    assert_eq!(
        repo.find_commit(id)?.message()?,
        "Rewrote the opening\n\nAdded tension."
    );
    fs::remove_file(root.join(path))?;
    let removed = git.preview_revision()?;
    assert_eq!(removed.files[0].change, "Removed");
    git.save_revision(&removed.token, "Cut the opening")?;
    let mut index = repo.index()?;
    index.add_path(Path::new("private.txt"))?;
    index.write()?;
    assert!(git.preview_revision().is_err());
    Ok(())
}

#[test]
fn revisions_include_only_the_three_known_template_paths() {
    let temp = TestDir::new();
    let root = temp.path().join("vault");
    let store = GitStore::open(&root).expect("initialize repository");
    configure_identity(&root);
    fs::create_dir_all(root.join(".threadmark/templates")).expect("templates");
    fs::write(root.join(".threadmark/config.json"), "{}").expect("config");
    threadmark_core::ensure_cache_is_ignored(&root).expect("ignore cache");
    let templates = [
        ".threadmark/templates/person.md",
        ".threadmark/templates/place.md",
        ".threadmark/templates/object.md",
    ];
    for path in templates {
        fs::write(root.join(path), "# {{name}}").expect("write template");
    }
    fs::write(root.join(".threadmark/templates/private.md"), "skip").expect("private");
    let preview = store.preview_revision().expect("preview");
    for path in templates {
        assert!(preview.files.iter().any(|file| file.path == path));
    }
    assert!(preview
        .files
        .iter()
        .all(|file| !file.path.contains("private")));
    let commit_id = store.snapshot("Save templates").expect("create snapshot");
    let repository = Repository::open(&root).expect("open repository");
    let commit = repository.find_commit(commit_id).expect("find snapshot");
    let tree = commit.tree().expect("read snapshot tree");
    for path in templates {
        assert!(tree.get_path(Path::new(path)).is_ok());
    }
    assert!(tree
        .get_path(Path::new(".threadmark/templates/private.md"))
        .is_err());
}
