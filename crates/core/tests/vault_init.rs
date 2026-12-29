#![allow(missing_docs)]

use git2::Repository;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};
use threadmark_core::Vault;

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
            "threadmark-vault-init-{}-{timestamp}-{sequence}",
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

fn assert_cache_is_ignored(vault_path: &Path) {
    let cache_file = vault_path.join(".threadmark/index.sqlite");
    fs::write(&cache_file, "disposable cache").expect("create cache file");

    let repository = Repository::init(vault_path).expect("initialize test Git repository");
    assert!(
        repository
            .status_should_ignore(Path::new(".threadmark/index.sqlite"))
            .expect("check Git ignore rules"),
        ".threadmark/index.sqlite should be ignored"
    );
}

#[test]
fn init_creates_standard_directories_and_ignores_cache() {
    let temp_dir = TestDir::new();
    let vault_path = temp_dir.path().join("new-vault");

    Vault::init(&vault_path).expect("initialize vault");

    for relative_path in [
        "Chapters",
        "StoryBible/Characters",
        "StoryBible/Places",
        "StoryBible/Items",
        ".threadmark",
    ] {
        assert!(vault_path.join(relative_path).is_dir(), "{relative_path}");
    }
    assert_cache_is_ignored(&vault_path);
}

#[test]
fn init_is_idempotent_and_preserves_existing_files() {
    let temp_dir = TestDir::new();
    let vault_path = temp_dir.path().join("vault");

    Vault::init(&vault_path).expect("initialize vault");

    let chapter = vault_path.join("Chapters/existing.md");
    fs::write(&chapter, "existing chapter").expect("write existing chapter");
    let gitignore = vault_path.join(".gitignore");
    let original_gitignore = fs::read(&gitignore).expect("read .gitignore");

    Vault::init(&vault_path).expect("reinitialize vault");

    assert_eq!(
        fs::read(&chapter).expect("read existing chapter"),
        b"existing chapter"
    );
    assert_eq!(
        fs::read(&gitignore).expect("read .gitignore after reinitialization"),
        original_gitignore
    );
}

#[test]
fn init_preserves_partial_vault_contents_and_existing_ignore_rule() {
    let temp_dir = TestDir::new();
    let vault_path = temp_dir.path().join("partial-vault");
    fs::create_dir_all(vault_path.join("Chapters")).expect("create partial vault");
    let chapter = vault_path.join("Chapters/keep.md");
    fs::write(&chapter, "keep this chapter").expect("write existing chapter");

    let gitignore = vault_path.join(".gitignore");
    let original_gitignore = b"*.tmp\n/.threadmark/\n";
    fs::write(&gitignore, original_gitignore).expect("write existing .gitignore");

    Vault::init(&vault_path).expect("initialize partial vault");

    for relative_path in [
        "Chapters",
        "StoryBible/Characters",
        "StoryBible/Places",
        "StoryBible/Items",
        ".threadmark",
    ] {
        assert!(vault_path.join(relative_path).is_dir(), "{relative_path}");
    }
    assert_eq!(
        fs::read(&chapter).expect("read existing chapter"),
        b"keep this chapter"
    );
    assert_eq!(
        fs::read(&gitignore).expect("read .gitignore after initialization"),
        original_gitignore
    );
    assert_cache_is_ignored(&vault_path);
}

#[test]
fn init_appends_cache_ignore_after_later_negation() {
    let temp_dir = TestDir::new();
    let vault_path = temp_dir.path().join("vault");
    let gitignore = vault_path.join(".gitignore");
    let original_gitignore = b"/.threadmark/\n!/.threadmark/\n";
    fs::create_dir_all(&vault_path).expect("create vault directory");
    fs::write(&gitignore, original_gitignore).expect("write existing .gitignore");

    Vault::init(&vault_path).expect("initialize vault");

    let mut expected_gitignore = original_gitignore.to_vec();
    expected_gitignore.extend_from_slice(b"/.threadmark/\n");
    assert_eq!(
        fs::read(&gitignore).expect("read .gitignore after initialization"),
        expected_gitignore
    );
    assert_cache_is_ignored(&vault_path);
}

#[test]
fn init_does_not_accept_cache_ignore_with_leading_whitespace() {
    let temp_dir = TestDir::new();
    let vault_path = temp_dir.path().join("vault");
    let gitignore = vault_path.join(".gitignore");
    let original_gitignore = b" /.threadmark/\n";
    fs::create_dir_all(&vault_path).expect("create vault directory");
    fs::write(&gitignore, original_gitignore).expect("write existing .gitignore");

    Vault::init(&vault_path).expect("initialize vault");

    let mut expected_gitignore = original_gitignore.to_vec();
    expected_gitignore.extend_from_slice(b"/.threadmark/\n");
    assert_eq!(
        fs::read(&gitignore).expect("read .gitignore after initialization"),
        expected_gitignore
    );
    assert_cache_is_ignored(&vault_path);
}

#[test]
fn init_returns_an_error_when_vault_path_cannot_be_created() {
    let temp_dir = TestDir::new();
    let file_path = temp_dir.path().join("not-a-directory");
    fs::write(&file_path, "file").expect("create blocking file");

    let result = Vault::init(file_path.join("vault"));

    assert!(result.is_err());
}
