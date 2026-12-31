//! Work directly on saved Markdown. No editor or SQLite index is required.
mod storage;
use super::{args::Target, fail, print_output, report, ResultCli};
use clap::{Args, Subcommand};
use saphyr::{LoadableYamlNode, ScalarOwned as Scalar, YamlEmitter, YamlOwned as Yaml};
use serde_json::json;
use std::{
    collections::{BTreeMap, BTreeSet},
    ops::Range,
    path::{Path, PathBuf},
};
use threadmark_core::{index::DocumentError, parser::navigation_document};

type Files = BTreeMap<String, String>;

#[derive(Args)]
pub struct Options {
    #[arg(long, global = true)]
    vault: Option<PathBuf>,
    #[arg(long, global = true)]
    json: bool,
    /// Preview changes without writing any files
    #[arg(long, global = true)]
    dry_run: bool,
    #[command(subcommand)]
    action: Option<Action>,
}

#[derive(Subcommand)]
enum Action {
    /// Show threads and beats in manuscript order
    List,
    /// Create a plot thread
    NewThread {
        title: String,
        #[arg(long, default_value = "#527acf")]
        color: String,
    },
    /// Rename or recolor a thread
    EditThread {
        thread: String,
        #[arg(long)]
        title: Option<String>,
        #[arg(long)]
        color: Option<String>,
    },
    /// Delete a thread file, preserving all manuscript beats
    RemoveThread { thread: String },
    /// Append a beat to a chapter, optionally linking it to a thread
    NewBeat {
        chapter: String,
        label: String,
        #[arg(long)]
        details: Option<String>,
        #[arg(long)]
        status: Option<String>,
        #[arg(long)]
        thread: Option<String>,
        #[arg(long, requires = "thread")]
        milestone: Option<String>,
        #[arg(long)]
        end: Option<String>,
    },
    /// Edit a beat by ID or its listed chapter:line reference
    EditBeat {
        beat: String,
        #[arg(long)]
        label: Option<String>,
        #[arg(long)]
        details: Option<String>,
        #[arg(long)]
        status: Option<String>,
    },
    /// Reposition a start, set an end, or collapse to a point
    Move {
        beat: String,
        #[arg(long)]
        start: Option<String>,
        #[arg(long, conflicts_with = "point")]
        end: Option<String>,
        #[arg(long)]
        point: bool,
    },
    /// Remove a beat, its end and all memberships
    RemoveBeat { beat: String },
    /// Link a beat or replace its milestone (omit --milestone to clear)
    Link {
        thread: String,
        beat: String,
        #[arg(long)]
        milestone: Option<String>,
    },
    /// Remove one membership, preserving the beat
    Unlink { thread: String, beat: String },
}

#[derive(Clone)]
struct Location {
    scene: usize,
    path: String,
    range: Range<usize>,
    line: usize,
}
struct Beat {
    start: Location,
    end: Option<Location>,
    fields: Yaml,
}
struct Thread {
    path: String,
    fields: Yaml,
    header: Range<usize>,
}
#[derive(Default)]
struct Timeline {
    beats: Vec<Beat>,
    threads: BTreeMap<String, Thread>,
    errors: Vec<DocumentError>,
}

fn mapping(text: &str) -> ResultCli<Yaml> {
    let mut docs = Yaml::load_from_str(text).map_err(fail)?;
    if docs.len() != 1 || docs[0].as_mapping().is_none() {
        return Err(fail("Expected a YAML mapping"));
    }
    Ok(docs.remove(0))
}
fn string<'a>(fields: &'a Yaml, key: &str) -> ResultCli<&'a str> {
    fields
        .as_mapping_get(key)
        .and_then(Yaml::as_str)
        .filter(|s| !s.trim().is_empty() && !s.contains(['\r', '\n']))
        .ok_or_else(|| fail(format!("Expected single-line {key}")))
}
fn valid(id: &str) -> bool {
    !id.is_empty()
        && !id.starts_with(['.', '-'])
        && !id.contains("--")
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_.-".contains(&c))
}
fn identifier(fields: &Yaml) -> ResultCli<String> {
    let id = string(fields, "id")?;
    if !valid(id) {
        return Err(fail(format!("Invalid ID {id}")));
    }
    Ok(id.into())
}
fn set(fields: &mut Yaml, key: &str, value: impl Into<String>) -> ResultCli {
    fields
        .as_mapping_mut()
        .ok_or_else(|| fail("Invalid mapping"))?
        .insert(
            Yaml::Value(Scalar::String(key.into())),
            Yaml::Value(Scalar::String(value.into())),
        );
    Ok(())
}
fn links(fields: &Yaml) -> ResultCli<&Vec<Yaml>> {
    fields
        .as_mapping_get("beats")
        .and_then(Yaml::as_sequence)
        .ok_or_else(|| fail("Expected a beats array"))
}
fn thread(text: &str, path: &str) -> ResultCli<Thread> {
    let first = text
        .strip_prefix("---\r\n")
        .or_else(|| text.strip_prefix("---\n"))
        .ok_or_else(|| fail("Missing thread frontmatter"))?;
    let start = text.len() - first.len();
    let mut end = start;
    for line in first.split_inclusive('\n') {
        if line.trim_end() == "---" {
            let fields = mapping(&text[start..end])?;
            string(&fields, "title")?;
            let color = string(&fields, "color")?;
            if !color.starts_with('#')
                || color.len() != 7
                || !color.bytes().skip(1).all(|c| c.is_ascii_hexdigit())
            {
                return Err(fail("Expected #RRGGBB color"));
            }
            let mut seen = BTreeSet::new();
            for link in links(&fields)? {
                if !seen.insert(identifier(link)?) {
                    return Err(fail("Duplicate beat membership"));
                }
                if link.as_mapping_get("milestone").is_some() {
                    string(link, "milestone")?;
                }
            }
            return Ok(Thread {
                path: path.into(),
                fields,
                header: start..end,
            });
        }
        end += line.len();
    }
    Err(fail("Unclosed thread frontmatter"))
}
fn beat_fields(value: &str) -> ResultCli<Yaml> {
    let fields = if value.starts_with(['\r', '\n']) {
        mapping(value)?
    } else {
        let mut fields = Yaml::Mapping(Default::default());
        let (label, details) = value.trim().split_once('|').unwrap_or((value, ""));
        set(&mut fields, "label", label.trim())?;
        if !details.trim().is_empty() {
            set(&mut fields, "details", details.trim())?;
        }
        fields
    };
    string(&fields, "label")?;
    if fields.as_mapping_get("id").is_some() {
        identifier(&fields)?;
    }
    for key in ["details", "status", "location"] {
        if fields.as_mapping_get(key).is_some()
            && fields.as_mapping_get(key).and_then(Yaml::as_str).is_none()
        {
            return Err(fail(format!("Invalid beat {key}")));
        }
    }
    for key in ["characters", "tags"] {
        if fields.as_mapping_get(key).is_some()
            && !fields
                .as_mapping_get(key)
                .and_then(Yaml::as_sequence)
                .is_some_and(|v| v.iter().all(|e| e.as_str().is_some()))
        {
            return Err(fail(format!("Invalid beat {key}")));
        }
    }
    Ok(fields)
}

// Restrict edits to top-level HTML blocks. Inline examples, quotes and code are prose.
fn comments(body: &str) -> Vec<(usize, Range<usize>)> {
    let mut scene = 1;
    use pulldown_cmark::{Event, Parser, Tag};
    let mut depth = 0;
    let mut ranges = Vec::new();
    for (event, range) in Parser::new(body).into_offset_iter() {
        match event {
            Event::Start(tag) => {
                if depth == 0 && matches!(tag, Tag::HtmlBlock) {
                    let raw = &body[range.clone()];
                    let value = raw.trim();
                    if value.starts_with("<!-- beat")
                        && value.ends_with("-->")
                        && !value[..value.len() - 3].contains("-->")
                    {
                        let start = range.start + raw.len() - raw.trim_start().len();
                        ranges.push((scene, start..start + value.len()));
                    }
                }
                depth += 1;
            }
            Event::End(_) => depth -= 1,
            Event::Rule if depth == 0 => scene += 1,
            _ => {}
        }
    }
    ranges
}

impl Timeline {
    fn issue(&mut self, path: &str, message: impl Into<String>) {
        self.errors.push(DocumentError {
            path: path.into(),
            message: message.into(),
        });
    }
    fn scan(files: &Files, order: &[String]) -> Self {
        let mut result = Self::default();
        let mut starts = BTreeMap::new();
        for path in order {
            let text = &files[path];
            let body = match navigation_document(text.trim_start_matches('\u{feff}')) {
                Ok((_, body, _)) => body,
                Err(e) => {
                    result.issue(path, e.to_string());
                    continue;
                }
            };
            let prefix = text.len() - body.len();
            let mut line = 1;
            let mut last = 0;
            for (scene, range) in comments(body) {
                let raw = &body[range.clone()];
                let start = prefix + range.start;
                line += text[last..start].bytes().filter(|c| *c == b'\n').count();
                last = start;
                let loc = Location {
                    scene,
                    path: path.clone(),
                    line,
                    range: start..prefix + range.end,
                };
                if let Some(id) = raw
                    .strip_prefix("<!-- beat-end: ")
                    .and_then(|v| v.strip_suffix(" -->"))
                {
                    let beat: Option<&mut Beat> =
                        starts.get(id).and_then(|&i| result.beats.get_mut(i));
                    match beat {
                        Some(b) if b.end.is_none() => b.end = Some(loc),
                        _ => result
                            .issue(path, format!("Orphan, reversed or duplicate end for {id}")),
                    }
                } else if let Some(value) = raw
                    .strip_prefix("<!-- beat:")
                    .and_then(|v| v.strip_suffix("-->"))
                {
                    match beat_fields(value) {
                        Ok(fields) => {
                            if let Some(id) = fields.as_mapping_get("id").and_then(Yaml::as_str) {
                                if starts.insert(id.to_owned(), result.beats.len()).is_some() {
                                    result.issue(path, format!("Duplicate beat ID {id}"))
                                }
                            }
                            result.beats.push(Beat {
                                start: loc,
                                end: None,
                                fields,
                            });
                        }
                        Err((_, e)) => {
                            result.issue(path, format!("Beat at line {}: {e}", loc.line))
                        }
                    }
                }
            }
        }
        for (path, text) in files.iter().filter(|(p, _)| p.starts_with("Plot Threads/")) {
            match thread(text, path).and_then(|t| Ok((identifier(&t.fields)?, t))) {
                Ok((id, t)) => {
                    for link in t
                        .fields
                        .as_mapping_get("beats")
                        .and_then(Yaml::as_sequence)
                        .into_iter()
                        .flatten()
                    {
                        if let Some(key) = link.as_mapping_get("id").and_then(Yaml::as_str) {
                            if !starts.contains_key(key) {
                                result.issue(path, format!("Missing beat {key}"))
                            }
                        }
                    }
                    if result.threads.insert(id.clone(), t).is_some() {
                        result.issue(path, format!("Duplicate thread ID {id}"))
                    }
                }
                Err((_, e)) => result.issue(path, e),
            }
        }
        result
    }
}

mod edit;

pub fn validate(root: &Path) -> ResultCli<Vec<DocumentError>> {
    let (files, order) = storage::load(root)?;
    Ok(Timeline::scan(&files, &order).errors)
}

impl Timeline {
    fn list(&self, json: bool) -> ResultCli {
        let mut threads = Vec::new();
        let mut lines = Vec::new();
        for (id, t) in &self.threads {
            let title = string(&t.fields, "title")?;
            let color = string(&t.fields, "color")?;
            lines.push(format!("Thread {id}\t{title}\t{color}"));
            let mut members = Vec::new();
            for m in links(&t.fields)? {
                let key = identifier(m)?;
                let milestone = m.as_mapping_get("milestone").and_then(Yaml::as_str);
                lines.push(format!("  {key}\t{}", milestone.unwrap_or_default()));
                members.push(json!({"id":key,"milestone":milestone}));
            }
            threads
                .push(json!({"id":id,"title":title,"color":color,"path":t.path,"beats":members}));
        }
        let mut beats = Vec::new();
        for b in &self.beats {
            let reference = b.reference();
            let label = string(&b.fields, "label")?;
            let status = b
                .fields
                .as_mapping_get("status")
                .and_then(Yaml::as_str)
                .unwrap_or("planned");
            let end = b.end.as_ref().map(|e| &e.path);
            let path = &b.start.path;
            let line = b.start.line;
            lines.push(format!(
                "Beat {reference}\t{label}\t{status}\t{path}:{line}{}",
                end.map(|s| format!(" → {s}")).unwrap_or_default()
            ));
            beats.push(json!({"id":b.fields.as_mapping_get("id").and_then(Yaml::as_str),"reference":reference,"label":label,"status":status,"details":b.fields.as_mapping_get("details").and_then(Yaml::as_str),"chapter":path,"scene":b.start.scene,"line":line,"end":end}));
        }
        if json {
            report(&json!({"threads":threads,"beats":beats,"errors":self.errors}))?
        } else {
            for e in &self.errors {
                lines.push(format!("{}: {}", e.path, e.message))
            }
            if lines.is_empty() {
                lines.push("No plot threads or beats".into())
            }
            print_output(&lines.join("\n"))?;
        }
        if self.errors.is_empty() {
            Ok(())
        } else {
            Err((3, "Plot problems found".into()))
        }
    }
}

pub fn run(opts: Options) -> ResultCli {
    let root = Target {
        vault: opts.vault,
        json: opts.json,
    }
    .root()?;
    let (files, order) = storage::load(&root)?;
    let mut timeline = Timeline::scan(&files, &order);
    let action = opts.action.unwrap_or(Action::List);
    if matches!(action, Action::List) {
        return timeline.list(opts.json);
    }
    if let Some(e) = timeline.errors.first() {
        return Err((3, format!("{}: {}", e.path, e.message)));
    }
    let delta = match &action {
        Action::NewBeat { .. } => 1,
        Action::RemoveBeat { .. } => -1,
        _ => 0,
    };
    let expect_end = match &action {
        Action::NewBeat { end, .. } => Some(end.is_some()),
        Action::Move { point: true, .. } => Some(false),
        Action::Move { end: Some(_), .. } => Some(true),
        _ => None,
    };
    let mut next = files.clone();
    let id = timeline.change(action, &mut next, &order)?;
    let updated = Timeline::scan(&next, &order);
    if let Some(e) = updated.errors.first() {
        return Err(fail(format!("{}: {}", e.path, e.message)));
    }
    if updated.beats.len() as isize != timeline.beats.len() as isize + delta
        || expect_end.is_some_and(|want| {
            !updated
                .beats
                .iter()
                .any(|b| b.reference() == id && b.end.is_some() == want)
        })
    {
        return Err(fail(
            "Check Markdown around the destination. A beat marker would be hidden.",
        ));
    }
    let changed: Vec<_> = files
        .keys()
        .chain(next.keys())
        .filter(|p| files.get(*p) != next.get(*p))
        .cloned()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    if !opts.dry_run {
        storage::save(&root, &files, &next, &changed)?;
    }
    if opts.json {
        report(&json!({"id":id,"dry_run":opts.dry_run,"files":changed}))
    } else {
        print_output(&format!(
            "{}{}\n{}",
            if opts.dry_run { "Preview " } else { "" },
            id,
            changed.join("\n")
        ))
    }
}
