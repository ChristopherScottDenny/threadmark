pub mod error {
    use thiserror::Error;

    #[derive(Debug, Error)]
    pub enum ThreadmarkError {
        #[error("IO error: {0}")]
        Io(#[from] std::io::Error),
        #[error("Git error: {0}")]
        Git(#[from] git2::Error),
        #[error("Database error: {0}")]
        Db(#[from] rusqlite::Error),
        #[error("Parse error: {0}")]
        Parse(String),
    }

    pub type Result<T> = std::result::Result<T, ThreadmarkError>;
}

pub struct Vault {
    root: std::path::PathBuf,
}

impl Vault {
    pub fn init(path: impl AsRef<std::path::Path>) -> error::Result<Self> {
        use std::fs;

        let root = path.as_ref();
        fs::create_dir_all(root)?;
        for directory in [
            "Chapters",
            "StoryBible/Characters",
            "StoryBible/Places",
            ".threadmark",
        ] {
            fs::create_dir_all(root.join(directory))?;
        }

        ensure_cache_is_ignored(root)?;

        Ok(Self {
            root: root.to_path_buf(),
        })
    }

    pub fn root(&self) -> &std::path::Path {
        &self.root
    }
}

fn ensure_cache_is_ignored(root: &std::path::Path) -> error::Result<()> {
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
    contents.split(|byte| *byte == b'\n').any(|line| {
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        let line = trim_ascii(line);
        if line.is_empty() || line.starts_with(b"#") || line.starts_with(b"!") {
            return false;
        }

        matches!(
            line,
            b".threadmark"
                | b".threadmark/"
                | b"/.threadmark"
                | b"/.threadmark/"
                | b"**/.threadmark"
                | b"**/.threadmark/"
        )
    })
}

fn trim_ascii(mut bytes: &[u8]) -> &[u8] {
    while bytes.first().is_some_and(u8::is_ascii_whitespace) {
        bytes = &bytes[1..];
    }
    while bytes.last().is_some_and(u8::is_ascii_whitespace) {
        bytes = &bytes[..bytes.len() - 1];
    }
    bytes
}

pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_version_is_set() {
        assert!(!version().is_empty());
    }
}
