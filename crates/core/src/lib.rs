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
