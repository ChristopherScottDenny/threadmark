//! Read-only chapter completion checks shared by the inspector and CLI.
use crate::{
    error::{Result, ThreadmarkError},
    normalize::{normalize_link, LinkKey},
    parser::{frontmatter_field, optional_string, optional_strings, split_frontmatter},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
/// A selectable property or reference check.
pub enum Field {
    /// Explicit chapter title.
    Title,
    /// Numeric manuscript order.
    Position,
    /// Drafting stage.
    Status,
    /// Chapter summary.
    Summary,
    /// Point of view.
    Pov,
    /// Primary location.
    Location,
    /// Character list.
    Characters,
    /// Place list.
    Places,
    /// Tag list.
    Tags,
    /// Word or reading time target.
    WritingGoals,
    /// Resolution of POV and character references.
    CharacterLinks,
}

#[derive(Debug, Serialize, Deserialize)]
/// User preferences shared across vaults.
pub struct Preferences {
    /// Master switch.
    pub enabled: bool,
    /// Selected checks, retained when disabled.
    pub checks: BTreeSet<Field>,
}

impl Default for Preferences {
    fn default() -> Self {
        use Field::*;
        Self {
            enabled: true,
            checks: [Title, Status, Summary, CharacterLinks].into(),
        }
    }
}

/// Path beside the user settings file.
pub fn preferences_path() -> Result<PathBuf> {
    crate::settings::default_settings_path()
        .filter(|p| p.file_name().is_some())
        .map(|p| p.with_extension("health.json"))
        .ok_or_else(|| ThreadmarkError::Parse("Missing user settings path".into()))
}

impl Preferences {
    /// Read saved choices, using defaults only when absent.
    pub fn load() -> Result<Self> {
        let path = preferences_path()?;
        match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|e| ThreadmarkError::Parse(format!("{}: {e}", path.display()))),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(source) => Err(ThreadmarkError::IoAt { path, source }),
        }
    }
}

#[derive(Serialize)]
/// An actionable problem.
pub struct Finding {
    /// Property to focus.
    pub field: Field,
    /// Explanation including the affected reference when applicable.
    pub message: String,
}

#[derive(Serialize)]
/// One unit of completion.
pub struct Check {
    /// Selected check.
    pub field: Field,
    /// Outstanding issues, empty on success.
    pub findings: Vec<Finding>,
}

#[derive(Serialize)]
/// Completion for one chapter.
pub struct Report {
    /// Number of checks with no findings.
    pub completed: usize,
    /// Number of selected checks.
    pub total: usize,
    /// Detailed results in field order.
    pub checks: Vec<Check>,
}

#[derive(Default)]
/// Normalized Story Bible names mapped to chapter fields and canonical titles, or None for collisions.
pub struct Catalog(HashMap<LinkKey, Option<(String, &'static str)>>);

impl Catalog {
    /// Register a sheet and its unique aliases.
    pub fn add(&mut self, path: &str, markdown: &str) -> Result<()> {
        let header = split_frontmatter(markdown)?
            .0
            .unwrap_or_else(|| saphyr::YamlOwned::Mapping(Default::default()));
        let field = match optional_string(&header, "type")?.as_deref() {
            Some("person") => "characters",
            Some("place") => "places",
            None if path.starts_with("StoryBible/Characters/") => "characters",
            None if path.starts_with("StoryBible/Places/") => "places",
            _ => "",
        };
        let title = optional_string(&header, "title")?
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| {
                Path::new(path)
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .replace(['-', '_'], " ")
            });
        let names = std::iter::once(title.clone())
            .chain(optional_strings(&header, "aliases")?.unwrap_or_default())
            .map(|s| normalize_link(&s))
            .collect::<HashSet<_>>();
        for name in names {
            if !name.is_empty() {
                self.0
                    .entry(name)
                    .and_modify(|v| *v = None)
                    .or_insert_with(|| Some((title.clone(), field)));
            }
        }
        Ok(())
    }

    pub(crate) fn chapter_entry(&self, target: &str) -> Option<(&str, &str)> {
        let (name, field) = self.0.get(&normalize_link(target))?.as_ref()?;
        (!field.is_empty() && !name.contains(['[', ']', '|', '#', '\r', '\n']))
            .then_some((name, field))
    }

    fn resolve(&self, field: Field, raw: &str) -> Option<Finding> {
        let raw = raw.trim();
        let name = raw
            .strip_prefix("[[")
            .and_then(|s| s.strip_suffix("]]"))
            .unwrap_or(raw)
            .split(['|', '#'])
            .next()?
            .trim();
        if raw.is_empty() {
            return None;
        }
        let reason = match self.0.get(&normalize_link(name)) {
            Some(Some((_, "characters"))) => return None,
            Some(None) => "Ambiguous character",
            _ => "Missing character sheet",
        };
        Some(Finding {
            field,
            message: format!("{reason} · {raw}"),
        })
    }
}

/// Evaluate explicit metadata only, returning no score when inactive.
pub fn evaluate(prefs: &Preferences, markdown: &str, catalog: &Catalog) -> Result<Option<Report>> {
    use Field::*;
    if !prefs.enabled || prefs.checks.is_empty() {
        return Ok(None);
    }
    let header = split_frontmatter(markdown)?
        .0
        .unwrap_or_else(|| saphyr::YamlOwned::Mapping(Default::default()));
    let filled = |s: String| !s.trim().is_empty();
    let list = |items: Option<Vec<String>>| items.is_some_and(|v| v.into_iter().any(filled));
    let mut checks = Vec::new();
    for &field in &prefs.checks {
        let mut findings = Vec::new();
        let present = match field {
            Title => optional_string(&header, "title")?.is_some_and(filled),
            Position => frontmatter_field(&header, "position")
                .and_then(|v| v.as_integer())
                .is_some(),
            Status => optional_string(&header, "status")?.is_some_and(filled),
            Summary => optional_string(&header, "summary")?.is_some_and(filled),
            Pov => optional_string(&header, "pov")?.is_some_and(filled),
            Location => optional_string(&header, "location")?.is_some_and(filled),
            Characters => list(optional_strings(&header, "characters")?),
            Places => list(optional_strings(&header, "places")?),
            Tags => list(optional_strings(&header, "tags")?),
            WritingGoals => crate::goals::chapter_goals(&header)?
                .is_some_and(|g| g.words.or(g.reading_time_seconds).is_some()),
            CharacterLinks => {
                findings.extend(
                    optional_string(&header, "pov")?
                        .iter()
                        .filter_map(|s| catalog.resolve(Pov, s)),
                );
                findings.extend(
                    optional_strings(&header, "characters")?
                        .iter()
                        .flatten()
                        .filter_map(|s| catalog.resolve(Characters, s)),
                );
                true
            }
        };
        if !present {
            findings.push(Finding {
                field,
                message: "Missing value".into(),
            });
        }
        checks.push(Check { field, findings });
    }
    Ok(Some(Report {
        completed: checks.iter().filter(|c| c.findings.is_empty()).count(),
        total: checks.len(),
        checks,
    }))
}

#[derive(Serialize)]
/// Saved chapter result.
pub struct Chapter {
    /// Vault-relative Markdown path.
    pub path: String,
    #[serde(flatten)]
    /// Completion details.
    pub report: Report,
}

/// Read chapter metadata in file order, optionally selecting one filename or vault-relative path.
pub fn saved(root: &Path, prefs: &Preferences, selected: Option<&str>) -> Result<Vec<Chapter>> {
    if !prefs.enabled || prefs.checks.is_empty() {
        return Ok(vec![]);
    }
    let mut catalog = Catalog::default();
    let mut chapters = vec![];
    for folder in [
        "Chapters",
        "StoryBible/Characters",
        "StoryBible/Places",
        "StoryBible/Items",
    ] {
        if folder != "Chapters" && !prefs.checks.contains(&Field::CharacterLinks) {
            continue;
        }
        let dir = root.join(folder);
        if !dir.try_exists()? {
            continue;
        }
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let file = entry.path();
            if !entry.file_type()?.is_file()
                || !file
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
            {
                continue;
            }
            let name = entry.file_name();
            let name = name.to_string_lossy();
            let path = format!("{folder}/{name}");
            if folder == "Chapters" {
                if selected.is_none_or(|s| s == name || s == path) {
                    chapters.push((path, file));
                }
            } else {
                let text = fs::read_to_string(file)?;
                catalog
                    .add(&path, text.trim_start_matches('\u{feff}'))
                    .map_err(|e| ThreadmarkError::Parse(format!("{path}: {e}")))?;
            }
        }
    }
    chapters.sort();
    if selected.is_some() && chapters.is_empty() {
        return Err(ThreadmarkError::Parse("Unknown chapter".into()));
    }
    let mut results = vec![];
    for (path, file) in chapters {
        let text = fs::read_to_string(file)?;
        if let Some(report) = evaluate(prefs, text.trim_start_matches('\u{feff}'), &catalog)
            .map_err(|e| ThreadmarkError::Parse(format!("{path}: {e}")))?
        {
            results.push(Chapter { path, report });
        }
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use Field::*;

    #[test]
    fn disabled_and_empty_skip_parsing() -> Result<()> {
        let mut prefs = Preferences {
            enabled: false,
            ..Default::default()
        };
        let catalog = Catalog::default();
        assert!(evaluate(&prefs, "---\nbroken", &catalog)?.is_none());
        prefs.enabled = true;
        prefs.checks.clear();
        assert!(evaluate(&prefs, "---\nbroken", &catalog)?.is_none());
        Ok(())
    }

    #[test]
    fn explicit_values_only() -> Result<()> {
        let prefs = Preferences {
            enabled: true,
            checks: [
                Title,
                Position,
                Status,
                Summary,
                Pov,
                Location,
                Characters,
                Places,
                Tags,
                WritingGoals,
            ]
            .into(),
        };
        let catalog = Catalog::default();
        let text="---\nposition: 0\nstatus: draft\nsummary: ' '\npov: Ada\nlocation: Port\ncharacters: []\nplaces: [Port]\ntags: [' ']\nwriting_goals: {words: 300}\n---\n# Title";
        let result = evaluate(&prefs, text, &catalog)?.expect("active");
        assert_eq!((result.completed, result.total), (6, 10));
        assert_eq!(
            evaluate(&prefs, "# Title", &catalog)?
                .expect("active")
                .completed,
            0
        );
        Ok(())
    }

    #[test]
    fn character_names_aliases_and_conflicts_count_once() -> Result<()> {
        let mut catalog = Catalog::default();
        catalog.add(
            "StoryBible/Characters/Ada.md",
            "---\naliases: [Ada, Countess, A]\n---\n",
        )?;
        catalog.add("StoryBible/Places/Port.md", "---\naliases: [A]\n---\n")?;
        let prefs = Preferences {
            enabled: true,
            checks: [CharacterLinks].into(),
        };
        let result = evaluate(
            &prefs,
            "---\npov: '[[countess]]'\ncharacters: [Ada, A, Port, Missing]\n---\n",
            &catalog,
        )?
        .expect("active");
        assert_eq!((result.completed, result.total), (0, 1));
        let issues = &result.checks[0].findings;
        assert_eq!(issues.len(), 3);
        assert!(issues[0].message.contains("Ambiguous"));
        assert_eq!(issues[2].field, Characters);
        Ok(())
    }
}
