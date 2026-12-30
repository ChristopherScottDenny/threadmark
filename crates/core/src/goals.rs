//! Portable writing goals stored in book.yaml and chapter frontmatter.

use std::ffi::OsString;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use saphyr::{
    LoadableYamlNode, MappingOwned as Hash, ScalarOwned as Scalar, YamlEmitter, YamlOwned as Yaml,
};
use saphyr_parser::{Event, EventReceiver, Parser};
use serde::Serialize;

use crate::error::{Result, ThreadmarkError};
use crate::parser::count_words;

pub mod book;

static TEMP_FILE_SEQUENCE: AtomicU64 = AtomicU64::new(0);

/// Default reading speed in words per minute.
pub const DEFAULT_WPM: f64 = 240.0;

/// A partial update to the goal settings. Unspecified fields are unchanged.
#[derive(Debug, Default)]
pub struct GoalUpdate {
    /// Word count target.
    pub words: Option<u64>,
    /// Reading time target in seconds.
    pub seconds: Option<u64>,
    /// Reading speed in words per minute, available for vault goals only.
    pub wpm: Option<f64>,
}

/// Fields to remove from the goal settings.
#[derive(Debug, Default)]
pub struct GoalClear {
    /// Remove the word count target.
    pub words: bool,
    /// Remove the reading time target.
    pub seconds: bool,
    /// Remove the reading speed override.
    pub wpm: bool,
}

/// Progress towards a positive target.
#[derive(Debug, Serialize)]
pub struct Measure {
    /// Current value, in words or seconds.
    pub current: u64,
    /// Target value, in the same units.
    pub target: u64,
    /// Amount remaining before the target.
    pub remaining: u64,
    /// Amount exceeding the target.
    pub over: u64,
    /// Percentage of the target achieved; may exceed 100.
    pub percent: f64,
}

/// Progress for a manuscript or chapter.
#[derive(Debug, Serialize)]
pub struct Progress {
    /// Current word count.
    pub words: u64,
    /// Estimated reading time rounded to the nearest second.
    pub reading_seconds: u64,
    /// Word goal progress, if configured.
    pub word_goal: Option<Measure>,
    /// Reading time goal progress, if configured.
    pub reading_goal: Option<Measure>,
}

/// Chapter report.
#[derive(Debug, Serialize)]
pub struct ChapterReport {
    /// Path relative to the vault.
    pub path: String,
    /// Chapter progress.
    pub progress: Progress,
}

/// Complete vault report.
#[derive(Debug, Serialize)]
pub struct Report {
    /// Effective reading speed in words per minute.
    pub wpm: f64,
    /// Aggregate manuscript progress.
    pub vault: Progress,
    /// Each chapter, including those without goals.
    pub chapters: Vec<ChapterReport>,
}

#[derive(Default)]
struct Settings {
    words: Option<u64>,
    seconds: Option<u64>,
    wpm: Option<f64>,
}

fn invalid(message: impl Into<String>) -> ThreadmarkError {
    ThreadmarkError::Parse(message.into())
}

fn key(name: &str) -> Yaml {
    Yaml::Value(Scalar::String(name.into()))
}

fn mapping(text: &str, description: &str) -> Result<Hash> {
    if text.trim().is_empty() {
        return Ok(Hash::new());
    }
    let docs = Yaml::load_from_str(text)
        .map_err(|e| invalid(format!("{description}: invalid YAML: {e}")))?;
    match docs.as_slice() {
        [Yaml::Mapping(map)] => Ok(map.clone()),
        _ => Err(invalid(format!("{description}: expected one YAML mapping"))),
    }
}

/// Chapter targets stored under `writing_goals` in Markdown frontmatter.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, serde::Deserialize)]
pub struct ChapterGoals {
    /// Target prose word count.
    pub words: Option<u64>,
    /// Target reading duration in seconds.
    pub reading_time_seconds: Option<u64>,
}

pub(crate) fn chapter_goals(yaml: &Yaml) -> Result<Option<ChapterGoals>> {
    let Some(map) = yaml.as_mapping() else {
        return Ok(None);
    };
    if !map.contains_key(&key("writing_goals")) {
        return Ok(None);
    }
    let targets = settings(map, true)?;
    Ok(Some(ChapterGoals {
        words: targets.words,
        reading_time_seconds: targets.seconds,
    }))
}

fn settings(map: &Hash, chapter: bool) -> Result<Settings> {
    let Some(value) = map.get(&key("writing_goals")) else {
        return Ok(Settings::default());
    };
    let Yaml::Mapping(goals) = value else {
        return Err(invalid("writing_goals must be a mapping"));
    };
    fn integer(map: &Hash, name: &str) -> Result<Option<u64>> {
        match map.get(&key(name)) {
            None => Ok(None),
            Some(Yaml::Value(Scalar::Integer(n))) if *n > 0 => Ok(Some(*n as u64)),
            _ => Err(invalid(format!(
                "writing_goals.{name} must be a positive integer"
            ))),
        }
    }
    let wpm = match goals.get(&key("wpm")) {
        None => None,
        Some(_) if chapter => {
            return Err(invalid("writing_goals.wpm is only allowed in book.yaml"))
        }
        Some(Yaml::Value(Scalar::Integer(n))) => Some(*n as f64),
        Some(Yaml::Value(Scalar::FloatingPoint(n))) => Some(n.0),
        Some(Yaml::Representation(n, _, _)) => Some(
            n.parse::<f64>()
                .map_err(|_| invalid("invalid writing_goals.wpm"))?,
        ),
        _ => return Err(invalid("writing_goals.wpm must be a positive number")),
    };
    if wpm.is_some_and(|n| !n.is_finite() || n <= 0.0) {
        return Err(invalid("writing_goals.wpm must be a positive number"));
    }
    Ok(Settings {
        words: integer(goals, "words")?,
        seconds: integer(goals, "reading_time_seconds")?,
        wpm,
    })
}

fn vault(root: &Path) -> Result<()> {
    if !root.is_dir()
        || !root.join("Chapters").is_dir()
        || !root.join("StoryBible/Characters").is_dir()
        || !root.join("StoryBible/Places").is_dir()
    {
        return Err(invalid(format!("{} is not a vault", root.display())));
    }
    Ok(())
}

fn chapter_path(root: &Path, chapter: &Path) -> Result<PathBuf> {
    let name = match chapter.components().collect::<Vec<_>>().as_slice() {
        [Component::Normal(name)] => *name,
        [Component::Normal(dir), Component::Normal(name)] if *dir == "Chapters" => *name,
        _ => return Err(invalid("chapter must be a file in Chapters/")),
    };
    let path = root.join("Chapters").join(name);
    if path.extension().and_then(|s| s.to_str()) != Some("md") || !path.is_file() {
        return Err(invalid(format!("chapter not found: {}", chapter.display())));
    }
    let parent = fs::canonicalize(root.join("Chapters"))?;
    let canonical = fs::canonicalize(&path)?;
    if canonical.parent() != Some(parent.as_path()) {
        return Err(invalid("chapter must be a file in Chapters/"));
    }
    Ok(path)
}

fn line_content(line: &str) -> &str {
    line.strip_suffix('\n')
        .unwrap_or(line)
        .strip_suffix('\r')
        .unwrap_or(line.strip_suffix('\n').unwrap_or(line))
}

// Returns YAML and the unmodified suffix beginning with the closing delimiter.
fn frontmatter(content: &str) -> Result<Option<(&str, &str, &str)>> {
    let mut lines = content.split_inclusive('\n');
    let first = lines.next().unwrap_or("");
    if line_content(first) != "---" {
        return Ok(None);
    }
    let mut offset = first.len();
    for line in lines {
        if matches!(line_content(line), "---" | "...") {
            return Ok(Some((
                &content[first.len()..offset],
                &content[offset..],
                first,
            )));
        }
        offset += line.len();
    }
    Err(invalid("frontmatter is missing a closing delimiter"))
}

fn read_book(root: &Path) -> Result<(Hash, bool)> {
    match book_source(root)? {
        Some(text) => Ok((mapping(&text, "book.yaml")?, true)),
        None => Ok((Hash::new(), false)),
    }
}

fn book_source(root: &Path) -> Result<Option<String>> {
    let path = root.join("book.yaml");
    match fs::symlink_metadata(&path) {
        Ok(metadata) if !metadata.file_type().is_file() => {
            return Err(invalid("book.yaml must be a regular file"));
        }
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    }
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Read the vault's preferred reading speed without scanning chapter files.
pub fn reading_speed(root: &Path) -> Result<f64> {
    let (book, _) = read_book(root)?;
    Ok(settings(&book, false)?.wpm.unwrap_or(DEFAULT_WPM))
}

fn read_chapter(path: &Path) -> Result<(String, Hash)> {
    let content = fs::read_to_string(path)?;
    let map = match frontmatter(&content)? {
        Some((yaml, _, _)) => mapping(yaml, "chapter frontmatter")?,
        None => Hash::new(),
    };
    Ok((content, map))
}

fn emit(map: Hash) -> Result<String> {
    let mut output = String::new();
    YamlEmitter::new(&mut output)
        .dump(&(&Yaml::Mapping(map)).into())
        .map_err(|e| invalid(format!("cannot encode YAML: {e}")))?;
    Ok(output)
}

fn write_atomic(path: &Path, content: &[u8]) -> Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| invalid("cannot write a file without a parent directory"))?;
    let name = path
        .file_name()
        .ok_or_else(|| invalid("cannot write a file without a name"))?;
    let permissions = match fs::metadata(path) {
        Ok(metadata) => Some(metadata.permissions()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(error.into()),
    };

    let (temp_path, mut file) = loop {
        let sequence = TEMP_FILE_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let mut temp_name = OsString::from(".");
        temp_name.push(name);
        temp_name.push(format!(".{}.{}.tmp", std::process::id(), sequence));
        let temp_path = parent.join(temp_name);
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp_path)
        {
            Ok(file) => break (temp_path, file),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.into()),
        }
    };

    let result = file
        .write_all(content)
        .and_then(|()| file.sync_all())
        .and_then(|()| match permissions {
            Some(permissions) => file.set_permissions(permissions),
            None => Ok(()),
        });
    drop(file);
    if let Err(error) = result {
        let _ = fs::remove_file(&temp_path);
        return Err(error.into());
    }
    if let Err(error) = fs::rename(&temp_path, path) {
        let _ = fs::remove_file(&temp_path);
        return Err(error.into());
    }
    Ok(())
}

fn ensure_rewrite_safe(yaml: &str) -> Result<()> {
    struct Tags(bool);
    impl EventReceiver<'_> for Tags {
        fn on_event(&mut self, event: Event) {
            if matches!(
                event,
                Event::Scalar(_, _, _, Some(_))
                    | Event::SequenceStart(_, Some(_))
                    | Event::MappingStart(_, Some(_))
            ) {
                self.0 = true;
            }
        }
    }
    let mut tags = Tags(false);
    Parser::new_from_str(yaml)
        .load(&mut tags, true)
        .map_err(|e| invalid(format!("invalid YAML: {e}")))?;
    if tags.0 {
        return Err(invalid(
            "cannot safely rewrite YAML containing explicit tags",
        ));
    }
    Ok(())
}

fn update_map(map: &mut Hash, update: &GoalUpdate, clear: &GoalClear) -> Result<()> {
    let mut goals = match map.remove(&key("writing_goals")) {
        None => Hash::new(),
        Some(Yaml::Mapping(goals)) => goals,
        Some(_) => return Err(invalid("writing_goals must be a mapping")),
    };
    for (name, value, remove) in [
        ("words", update.words, clear.words),
        ("reading_time_seconds", update.seconds, clear.seconds),
    ] {
        if remove {
            goals.remove(&key(name));
        }
        if let Some(value) = value {
            let value =
                i64::try_from(value).map_err(|_| invalid(format!("{name} is too large")))?;
            if value <= 0 {
                return Err(invalid(format!("{name} must be positive")));
            }
            goals.insert(key(name), Yaml::Value(Scalar::Integer(value)));
        }
    }
    if clear.wpm {
        goals.remove(&key("wpm"));
    }
    if let Some(wpm) = update.wpm {
        if !wpm.is_finite() || wpm <= 0.0 {
            return Err(invalid("wpm must be a positive number"));
        }
        goals.insert(key("wpm"), Yaml::Value(Scalar::FloatingPoint(wpm.into())));
    }
    if !goals.is_empty() {
        map.insert(key("writing_goals"), Yaml::Mapping(goals));
    }
    Ok(())
}

/// Set or clear fields in a vault or chapter goal, preserving other metadata and chapter prose.
pub fn change(
    root: &Path,
    chapter: Option<&Path>,
    update: GoalUpdate,
    clear: GoalClear,
) -> Result<()> {
    plan_change(root, chapter, update, clear, false)
}

/// Validate and prepare a goal change, optionally skipping the final atomic write.
pub fn plan_change(
    root: &Path,
    chapter: Option<&Path>,
    update: GoalUpdate,
    clear: GoalClear,
    dry_run: bool,
) -> Result<()> {
    vault(root)?;
    if chapter.is_some() && (update.wpm.is_some() || clear.wpm) {
        return Err(invalid("wpm can only be configured for the vault"));
    }
    let (book, _) = read_book(root)?;
    settings(&book, false)?;
    if let Some(chapter) = chapter {
        let path = chapter_path(root, chapter)?;
        let (content, mut map) = read_chapter(&path)?;
        settings(&map, true)?;
        let original = map.clone();
        update_map(&mut map, &update, &clear)?;
        if map == original {
            return Ok(());
        }
        if let Some((yaml, _, _)) = frontmatter(&content)? {
            ensure_rewrite_safe(yaml)?;
        }
        let yaml = emit(map)?;
        let new_content = match frontmatter(&content)? {
            Some((_, suffix, first)) => {
                let newline = if first.ends_with("\r\n") {
                    "\r\n"
                } else {
                    "\n"
                };
                let emitted = yaml
                    .strip_prefix("---\n")
                    .unwrap_or(&yaml)
                    .replace('\n', newline);
                format!("{first}{emitted}{newline}{suffix}")
            }
            None => format!("{yaml}\n---\n{content}"),
        };
        if !dry_run && new_content != content {
            write_atomic(&fs::canonicalize(&path)?, new_content.as_bytes())?;
        }
    } else {
        let mut map = book;
        let original = map.clone();
        update_map(&mut map, &update, &clear)?;
        if map == original {
            return Ok(());
        }
        if root.join("book.yaml").exists() {
            ensure_rewrite_safe(&fs::read_to_string(root.join("book.yaml"))?)?;
        }
        let output = format!("{}\n", emit(map)?);
        if !dry_run {
            write_atomic(&root.join("book.yaml"), output.as_bytes())?;
        }
    }
    Ok(())
}

fn progress(words: u64, goals: &Settings, wpm: f64) -> Result<Progress> {
    let seconds = (words as f64 * 60.0 / wpm).round();
    if !seconds.is_finite() || seconds >= u64::MAX as f64 {
        return Err(invalid("estimated reading time is too large"));
    }
    let seconds = seconds as u64;
    fn measure(current: u64, target: u64) -> Measure {
        Measure {
            current,
            target,
            remaining: target.saturating_sub(current),
            over: current.saturating_sub(target),
            percent: current as f64 * 100.0 / target as f64,
        }
    }
    Ok(Progress {
        words,
        reading_seconds: seconds,
        word_goal: goals.words.map(|target| measure(words, target)),
        reading_goal: goals.seconds.map(|target| measure(seconds, target)),
    })
}

/// Compute manuscript and chapter progress without modifying the vault.
pub fn report(root: &Path) -> Result<Report> {
    vault(root)?;
    let (book, _) = read_book(root)?;
    let goals = settings(&book, false)?;
    let wpm = goals.wpm.unwrap_or(DEFAULT_WPM);
    let mut paths = Vec::new();
    for entry in fs::read_dir(root.join("Chapters"))? {
        let entry = entry?;
        if entry.path().extension().and_then(|s| s.to_str()) == Some("md") {
            paths.push(chapter_path(root, Path::new(&entry.file_name()))?);
        }
    }
    paths.sort();
    let mut words = 0u64;
    let mut chapters = Vec::new();
    for path in paths {
        let (content, map) = read_chapter(&path)?;
        let chapter_goals = settings(&map, true)?;
        let count = count_words(&content)? as u64;
        words = words
            .checked_add(count)
            .ok_or_else(|| invalid("word count is too large"))?;
        let name = path
            .file_name()
            .ok_or_else(|| invalid("invalid chapter path"))?;
        chapters.push(ChapterReport {
            path: format!("Chapters/{}", name.to_string_lossy()),
            progress: progress(count, &chapter_goals, wpm)?,
        });
    }
    Ok(Report {
        wpm,
        vault: progress(words, &goals, wpm)?,
        chapters,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fractional_wpm_and_quoted_metadata_survive_goal_edits() {
        let mut map = mapping(
            "title: '001'\nextra: [true, 'null', '1.50']\nwriting_goals: {wpm: 180.5}",
            "book",
        )
        .expect("parse book");
        assert_eq!(settings(&map, false).expect("settings").wpm, Some(180.5));
        update_map(
            &mut map,
            &GoalUpdate {
                wpm: Some(201.25),
                ..Default::default()
            },
            &GoalClear::default(),
        )
        .expect("change wpm");
        let saved = emit(map.clone()).expect("emit book");
        assert_eq!(mapping(&saved, "book").expect("reload book"), map);
    }

    #[test]
    fn progress_reports_reading_time_overflow() {
        let result = progress(u64::MAX, &Settings::default(), 1.0);

        assert!(matches!(result, Err(ThreadmarkError::Parse(_))));
    }

    #[test]
    fn update_map_rejects_non_mapping_existing_goals() {
        let mut map = mapping("writing_goals: true", "test").expect("parse test mapping");

        let result = update_map(
            &mut map,
            &GoalUpdate {
                words: Some(10),
                ..Default::default()
            },
            &GoalClear::default(),
        );

        assert!(matches!(result, Err(ThreadmarkError::Parse(_))));
    }

    #[test]
    fn write_atomic_rejects_paths_without_a_parent_or_file_name() {
        assert!(matches!(
            write_atomic(Path::new(""), b"content"),
            Err(ThreadmarkError::Parse(_))
        ));
        assert!(matches!(
            write_atomic(Path::new("./"), b"content"),
            Err(ThreadmarkError::Parse(_))
        ));
    }
}
