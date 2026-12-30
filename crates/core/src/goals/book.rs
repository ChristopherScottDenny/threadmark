//! Manuscript metadata and optimistic updates to book.yaml.
use super::{book_source, ensure_rewrite_safe, invalid, key, mapping, settings, write_atomic};
use crate::error::Result;
use saphyr::{ScalarOwned as Scalar, YamlOwned as Yaml};
use serde::Serialize;
use std::path::Path;

/// Editable book properties with the original YAML for conflict detection.
#[derive(Debug, Serialize)]
pub struct Book {
    /// Exact text on disk, absent for new books.
    pub source: Option<String>,
    /// Manuscript title independent of the vault name.
    pub title: Option<String>,
    /// Optional subtitle.
    pub subtitle: Option<String>,
    /// Author credit.
    pub author: Option<String>,
    /// Language tag.
    pub language: Option<String>,
    /// Author-defined genre.
    pub genre: Option<String>,
    /// Series name.
    pub series: Option<String>,
    /// One-based volume number.
    pub series_number: Option<u64>,
    /// Manuscript synopsis.
    pub synopsis: Option<String>,
    /// Whole-manuscript word target.
    pub words: Option<u64>,
    /// Target reading duration in seconds.
    pub reading_time_seconds: Option<u64>,
    /// Reading speed in words per minute.
    pub wpm: Option<f64>,
}

fn parse(source: Option<String>) -> Result<Book> {
    let raw = source.as_deref().unwrap_or_default();
    ensure_rewrite_safe(raw)?;
    let map = mapping(raw, "book.yaml")?;
    let text = |name: &str| match map.get(&key(name)) {
        None | Some(Yaml::Value(Scalar::Null)) => Ok(None),
        Some(Yaml::Value(Scalar::String(value))) => Ok(Some(value.clone())),
        _ => Err(invalid(format!("book.yaml: {name} must be text"))),
    };
    let goals = settings(&map, false)?;
    let series_number = match map.get(&key("series_number")) {
        None | Some(Yaml::Value(Scalar::Null)) => None,
        Some(Yaml::Value(Scalar::Integer(n))) if *n > 0 => Some(*n as u64),
        _ => return Err(invalid("series_number must be a positive integer")),
    };
    if [series_number, goals.words, goals.seconds]
        .into_iter()
        .flatten()
        .any(|n| n > 9_007_199_254_740_991)
    {
        return Err(invalid("book.yaml: integer exceeds editor precision"));
    }
    Ok(Book {
        source,
        title: text("title")?,
        subtitle: text("subtitle")?,
        author: text("author")?,
        language: text("language")?,
        genre: text("genre")?,
        series: text("series")?,
        series_number,
        synopsis: text("synopsis")?,
        words: goals.words,
        reading_time_seconds: goals.seconds,
        wpm: goals.wpm,
    })
}

/// Read book.yaml or return empty properties when it does not exist.
pub fn load(root: &Path) -> Result<Book> {
    parse(book_source(root)?)
}

/// The editor patches a YAML document tree so comments and custom keys survive.
pub fn save(root: &Path, expected: Option<&str>, source: String) -> Result<f64> {
    let book = parse(Some(source.clone()))?;
    if book_source(root)?.as_deref() != expected {
        return Err(invalid(
            "book.yaml changed on disk. Reopen Book Properties before saving.",
        ));
    }
    write_atomic(&root.join("book.yaml"), source.as_bytes())?;
    Ok(book.wpm.unwrap_or(super::DEFAULT_WPM))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_before_replacing_and_detects_conflicts() -> Result<()> {
        let dir = std::env::temp_dir().join(format!("threadmark-book-{}", std::process::id()));
        let root = dir.as_path();
        std::fs::create_dir(root)?;
        assert!(load(root)?.source.is_none());
        let yaml = "# note\ntitle: Sky\ncustom: [a]\nwriting_goals: {wpm: 185.5}\n";
        assert_eq!(save(root, None, yaml.into())?, 185.5);
        let book = load(root)?;
        assert_eq!(book.title.as_deref(), Some("Sky"));
        assert!(save(root, None, "{}".into()).is_err());
        for bad in [
            "title: []",
            "series_number: 0",
            "writing_goals: {words: -1}",
            "[bad",
        ] {
            assert!(save(root, Some(yaml), bad.into()).is_err());
        }
        assert_eq!(load(root)?.source.as_deref(), Some(yaml));
        assert_eq!(save(root, Some(yaml), "{}".into())?, 240.0);
        assert!(save(root, Some(yaml), yaml.into()).is_err());
        std::fs::remove_dir_all(root)?;
        Ok(())
    }
}
