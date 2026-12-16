//! Threadmark Core — A cross-platform, local-first Markdown writing library.
//!
//! Provides offline parsing, word counting, Named Entity Recognition (NER) for characters/places,
//! Git integration, and manuscript export to formats like `.docx`, `.epub`, and Typst PDF.
//!
//! # Features
//! - **Markdown parsing** with YAML frontmatter support
//! - **Wikilink extraction** for cross-document linking (`[[Character]]`)
//! - **Word counting** excluding metadata and links
//! - **Vault management** for organizing story projects
//!
//! # Examples
//!
//! ```
//! use threadmark_core::parser::parse_markdown;
//!
//! let content = "---\ntitle: Chapter 1\n---\nMeet [[Alice]].";
//! let doc = parse_markdown(content);
//! assert_eq!(doc.wikilinks, ["Alice"]);
//! ```

/// Error types and result types for Threadmark operations.
pub mod error {
    use thiserror::Error;

    /// Error types for Threadmark operations.
    ///
    /// All operations in threadmark-core return [`Result<T>`] which is an alias for
    /// `std::result::Result<T, ThreadmarkError>`.
    ///
    /// # Examples
    ///
    /// ```
    /// use threadmark_core::error::ThreadmarkError;
    /// use threadmark_core::Vault;
    /// # fn main() -> Result<(), Box<dyn std::error::Error>> {
    ///
    /// let temp_dir = std::env::temp_dir().join(format!(
    ///     "threadmark-error-example-{}-{}",
    ///     std::process::id(),
    ///     std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_nanos()
    /// ));
    /// std::fs::create_dir(&temp_dir)?;
    /// let result = (|| -> Result<(), Box<dyn std::error::Error>> {
    ///     let file = temp_dir.join("not-a-directory");
    ///     std::fs::write(&file, "")?;
    ///     match Vault::init(file.join("vault")) {
    ///         Err(ThreadmarkError::Io(_)) => println!("I/O error"),
    ///         other => return Err(format!("expected an I/O error, got {other:?}").into()),
    ///     }
    ///     Ok(())
    /// })();
    /// std::fs::remove_dir_all(&temp_dir)?;
    /// result
    /// # }
    /// ```
    #[derive(Debug, Error)]
    pub enum ThreadmarkError {
        /// I/O error (file read/write, etc.)
        #[error("IO error: {0}")]
        Io(#[from] std::io::Error),
        /// Git repository error
        #[error("Git error: {0}")]
        Git(#[from] git2::Error),
        /// Database error
        #[error("Database error: {0}")]
        Db(#[from] rusqlite::Error),
        /// Markdown or YAML parsing error
        #[error("Parse error: {0}")]
        Parse(String),
        /// I/O error with the affected path
        #[error("IO error at {}: {source}", path.display())]
        IoAt {
            /// Path that could not be read, written, or traversed
            path: std::path::PathBuf,
            /// Underlying error
            source: std::io::Error,
        },
        /// The cache is unusable and must be rebuilt from Markdown
        #[error("Cache error: {0}")]
        Cache(String),
        /// Local NER model loading or inference error
        #[cfg(feature = "gline-ner")]
        #[error("NER error: {0}")]
        Ner(String),
    }

    /// Result type for Threadmark operations.
    pub type Result<T> = std::result::Result<T, ThreadmarkError>;
}

/// Markdown parsing and analysis utilities.
pub mod parser;

#[cfg(any(test, feature = "gline-ner"))]
#[path = "ner/chunk.rs"]
mod chunk;

/// Optional GLiNER-based named entity extraction.
#[cfg(feature = "gline-ner")]
pub mod ner;

/// Portable writing goals and derived progress.
pub mod goals;

/// Deterministic link normalization.
pub mod normalize;

/// Entity kinds, registry, and resolution.
pub mod entity;

/// Entity mention extraction APIs and the deterministic fallback.
pub mod extractor;

/// User-level Threadmark settings.
pub mod settings;

/// User corrections stored in Markdown frontmatter.
pub mod corrections;

/// Disposable SQLite index rebuilt from Markdown.
pub mod index;

/// Local Git snapshots and prose word-count diffs.
pub mod git_store;

/// A vault is a local directory containing Threadmark story files and metadata.
///
/// Initialize a vault with [`Vault::init`] to create the standard directory structure
/// (Chapters, StoryBible, .threadmark cache).
#[derive(Debug)]
pub struct Vault {
    /// Root directory path for this vault
    root: std::path::PathBuf,
}

impl Vault {
    /// Initialize a new vault at the specified path.
    ///
    /// Creates standard directories (Chapters, Scenes, StoryBible, .threadmark)
    /// and adds `.threadmark/` to `.gitignore` to exclude cache files from version control.
    ///
    /// Returns an error if directories cannot be created or `.gitignore` cannot be updated.
    pub fn init(path: impl AsRef<std::path::Path>) -> error::Result<Self> {
        Self::init_with_options(path.as_ref(), false)
    }

    /// Initializes a vault and adds a sample chapter and scene when missing.
    pub fn init_with_example_scene(path: impl AsRef<std::path::Path>) -> error::Result<Self> {
        Self::init_with_options(path.as_ref(), true)
    }

    fn init_with_options(root: &std::path::Path, with_example_scene: bool) -> error::Result<Self> {
        use std::fs;

        fs::create_dir_all(root)?;
        for directory in [
            "Chapters",
            "Scenes",
            "StoryBible/Characters",
            "StoryBible/Places",
            ".threadmark",
        ] {
            fs::create_dir_all(root.join(directory))?;
        }

        ensure_cache_is_ignored(root)?;

        if with_example_scene {
            create_example_scene(root)?;
        }

        Ok(Self {
            root: root.to_path_buf(),
        })
    }

    /// Returns the root path of this vault.
    pub fn root(&self) -> &std::path::Path {
        &self.root
    }
}

fn create_example_scene(root: &std::path::Path) -> error::Result<()> {
    const CONTENT: &str = "---\nid: scene-001\ntitle: The Arrival\nchapter_id: chapter-001\nposition: 1\nsynopsis: Nolan arrives at the station and notices something unusual.\nbeats:\n  - id: beat-001\n    title: Establish the setting\n    description: Introduce the station and atmosphere.\n    position: 1\n    status: revised\n  - id: beat-002\n    title: The missed calls\n    description: Nolan discovers three calls from Adrian.\n    position: 2\n    status: drafted\n---\n\nThe station was nearly empty when Nolan stepped through the doors.\n\nRain collected against the glass, blurring the lights of the city beyond.\n";
    let chapter_path = root.join("Chapters/chapter-001.md");
    let chapter = "---\nid: chapter-001\ntitle: The Arrival\nposition: 1\nsynopsis: Nolan reaches the city and begins his search.\n---\n";
    create_file_if_missing(&chapter_path, chapter.as_bytes())?;
    create_file_if_missing(&root.join("Scenes/scene-001.md"), CONTENT.as_bytes())?;
    Ok(())
}

fn create_file_if_missing(path: &std::path::Path, contents: &[u8]) -> error::Result<()> {
    use std::{fs::OpenOptions, io::Write};

    let mut file = match OpenOptions::new().write(true).create_new(true).open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => return Ok(()),
        Err(error) => return Err(error.into()),
    };
    file.write_all(contents)?;
    Ok(())
}

pub(crate) fn ensure_cache_is_ignored(root: &std::path::Path) -> error::Result<()> {
    use std::{
        fs::{self, OpenOptions},
        io::Write,
    };

    const IGNORE_RULE: &[u8] = b"/.threadmark/";
    let gitignore = root.join(".gitignore");
    let existing = match fs::read(&gitignore) {
        Ok(contents) => contents,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(error) => return Err(error.into()),
    };

    if has_cache_ignore_rule(&existing) {
        return Ok(());
    }

    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(gitignore)?;
    if !existing.is_empty() && !existing.ends_with(b"\n") {
        file.write_all(b"\n")?;
    }
    file.write_all(IGNORE_RULE)?;
    file.write_all(b"\n")?;
    Ok(())
}

fn has_cache_ignore_rule(contents: &[u8]) -> bool {
    let last_rule = contents
        .split(|byte| *byte == b'\n')
        .map(|line| line.strip_suffix(b"\r").unwrap_or(line))
        .map(trim_ascii_end)
        .rfind(|line| !line.is_empty() && !line.starts_with(b"#"));

    matches!(
        last_rule,
        Some(
            b".threadmark"
                | b".threadmark/"
                | b"/.threadmark"
                | b"/.threadmark/"
                | b"**/.threadmark"
                | b"**/.threadmark/"
        )
    )
}

fn trim_ascii_end(mut bytes: &[u8]) -> &[u8] {
    while bytes.last().is_some_and(u8::is_ascii_whitespace) {
        bytes = &bytes[..bytes.len() - 1];
    }
    bytes
}

/// Returns the Threadmark Core version.
pub fn version() -> &'static str {
    concat!(
        env!("CARGO_PKG_VERSION"),
        " (",
        env!("THREADMARK_GIT_HASH"),
        ")"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        path::PathBuf,
        sync::atomic::{AtomicU64, Ordering},
        time::{SystemTime, UNIX_EPOCH},
    };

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
                "threadmark-core-lib-{}-{timestamp}-{sequence}",
                std::process::id()
            ));
            fs::create_dir_all(&path).expect("create test directory");
            Self(path)
        }

        fn path(&self) -> &std::path::Path {
            &self.0
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn test_version_is_set() {
        assert!(!version().is_empty());
    }

    #[test]
    fn vault_root_returns_initialized_path() {
        let temp_dir = TestDir::new();
        let vault_path = temp_dir.path().join("vault");

        let vault = Vault::init(&vault_path).expect("initialize vault");

        assert_eq!(vault.root(), vault_path);
    }

    #[test]
    fn init_returns_an_error_when_gitignore_cannot_be_read() {
        let temp_dir = TestDir::new();
        fs::create_dir(temp_dir.path().join(".gitignore")).expect("create .gitignore directory");

        let result = Vault::init(temp_dir.path());

        assert!(matches!(result, Err(error::ThreadmarkError::Io(_))));
    }

    #[test]
    fn init_separates_existing_gitignore_content_without_a_trailing_newline() {
        let temp_dir = TestDir::new();
        let gitignore = temp_dir.path().join(".gitignore");
        fs::write(&gitignore, b"*.tmp").expect("write existing .gitignore");

        Vault::init(temp_dir.path()).expect("initialize vault");

        assert_eq!(
            fs::read(gitignore).expect("read updated .gitignore"),
            b"*.tmp\n/.threadmark/\n"
        );
    }

    #[test]
    fn cache_ignore_rule_trimming_handles_trailing_whitespace_and_crlf() {
        assert!(has_cache_ignore_rule(b"# cache\r\n/.threadmark/ \t\r\n"));
        assert!(!has_cache_ignore_rule(b"/.threadmark/\n!/.threadmark/\n"));
    }
}
