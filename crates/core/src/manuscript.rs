//! Saved chapter snapshots for headless export and navigation.
use crate::{
    error::{Result, ThreadmarkError},
    export,
    goals::book,
    parser::navigation_document,
};
use pulldown_cmark::{Event, Parser};
use std::{fs, path::Path};

#[derive(serde::Serialize)]
/// Saved chapter with optional scene detail.
pub struct Chapter {
    /// Stable frontmatter identity, when present.
    pub id: Option<String>,
    /// Vault-relative path.
    pub path: String,
    /// Frontmatter title or filename stem.
    pub title: String,
    /// Explicit reading order, if present.
    pub position: Option<i64>,
    /// Body word count.
    pub words: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    /// Ordered scenes when requested.
    pub scenes: Option<Vec<Scene>>,
    #[serde(skip)]
    markdown: String,
}

#[derive(serde::Serialize)]
/// A scene in reading order.
pub struct Scene {
    /// Stable scene marker identity, absent for implicit and legacy scenes.
    pub id: Option<String>,
    /// One-based index within the chapter.
    pub number: usize,
    /// Marker title or a numbered fallback.
    pub title: String,
}

pub(crate) fn scenes(body: &str) -> Vec<Scene> {
    let mut starts = vec![0];
    let mut depth = 0;
    for (event, range) in Parser::new(body).into_offset_iter() {
        match event {
            Event::Start(_) => depth += 1,
            Event::End(_) => depth -= 1,
            Event::Rule if depth == 0 => starts.push(range.end),
            _ => {}
        }
    }
    starts
        .into_iter()
        .enumerate()
        .map(|(i, start)| {
            let number = i + 1;
            let header = body[start..]
                .lines()
                .find(|line| !line.trim_matches([' ', '\t']).is_empty())
                .and_then(|line| {
                    let marker = line.trim_start_matches(' ');
                    if line.len() - marker.len() > 3 {
                        return None; // Indented code, not a scene header.
                    }
                    marker
                        .trim_end()
                        .strip_prefix("<!-- scene: ")?
                        .strip_suffix(" -->")
                });
            let id = header
                .and_then(|fields| fields.rsplit(" | ").next())
                .and_then(|field| field.strip_prefix("ID: "))
                .filter(|id| {
                    !id.is_empty()
                        && id
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || b"_.-".contains(&c))
                })
                .map(str::to_owned);
            let title = header
                .and_then(|fields| fields.split(" | ").find_map(|f| f.strip_prefix("Title: ")))
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
                .unwrap_or_else(|| format!("Scene {number}"));
            Scene { id, number, title }
        })
        .collect()
}

/// Read direct children only. Break position ties by numeric filename order.
pub fn chapters(root: &Path, include_scenes: bool) -> Result<Vec<Chapter>> {
    read_chapters(root, include_scenes, None)
}

fn read_chapters(
    root: &Path,
    include_scenes: bool,
    selection: Option<&[&str]>,
) -> Result<Vec<Chapter>> {
    let mut chapters = Vec::new();
    for entry in fs::read_dir(root.join("Chapters"))? {
        let entry = entry?;
        let file = entry.path();
        if !entry.file_type()?.is_file()
            || !file
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("md"))
        {
            continue;
        }
        let path = format!(
            "Chapters/{}",
            entry
                .file_name()
                .into_string()
                .map_err(|_| ThreadmarkError::Parse("Non-UTF8 chapter filename".into()))?
        );
        if selection.is_some_and(|paths| !paths.contains(&path.as_str())) {
            continue;
        }
        let mut markdown = fs::read_to_string(&file).map_err(|source| ThreadmarkError::IoAt {
            path: file.clone(),
            source,
        })?;
        if markdown.starts_with('\u{feff}') {
            markdown.remove(0);
        }
        let (nav, body, words) = navigation_document(&markdown)
            .map_err(|e| ThreadmarkError::Parse(format!("{path}: {e}")))?;
        let title = nav.title.unwrap_or_else(|| {
            file.file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned()
        });
        chapters.push(Chapter {
            id: nav.id,
            path,
            title,
            words,
            position: nav.position,
            scenes: include_scenes.then(|| scenes(body)),
            markdown,
        });
    }
    chapters.sort_by(|a, b| {
        (a.position.is_none(), a.position)
            .cmp(&(b.position.is_none(), b.position))
            .then_with(|| natord::compare(&a.path.to_lowercase(), &b.path.to_lowercase()))
            .then_with(|| a.path.cmp(&b.path))
    });
    Ok(chapters)
}

/// Compile saved sources in the same order as the outline.
pub fn compile(root: &Path, selection: Option<&[&str]>) -> Result<export::Manuscript> {
    let chapters = read_chapters(root, false, selection)?;
    let sources = chapters
        .iter()
        .map(|c| export::Source {
            path: &c.path,
            markdown: &c.markdown,
        })
        .collect::<Vec<_>>();
    export::compile(
        &root.file_name().unwrap_or_default().to_string_lossy(),
        Some(&book::load(root)?),
        &sources,
        selection,
    )
}
