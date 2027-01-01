//! Structural manuscript edits shared by desktop and CLI.
use crate::{
    error::{Result, ThreadmarkError},
    manuscript,
    parser::navigation_document,
};
use pulldown_cmark::{Event, Parser, Tag};
use serde::Serialize;
use std::{collections::BTreeMap, fs, io::Write, path::Path};
type Files = BTreeMap<String, String>;
fn fail(message: impl ToString) -> ThreadmarkError {
    ThreadmarkError::Parse(message.to_string())
}
fn replace(root: &Path, key: &str, before: Option<&String>, after: Option<&String>) -> Result<()> {
    if Path::new(key)
        .components()
        .any(|part| !matches!(part, std::path::Component::Normal(_)))
    {
        return Err(fail("Invalid file path"));
    }
    let path = root.join(key);
    let dir = path.parent().ok_or_else(|| fail("Missing directory"))?;
    if dir.is_symlink() || path.is_symlink() {
        return Err(fail("Linked file or directory"));
    }
    if before.is_none() {
        fs::create_dir_all(dir)?;
    }
    if dir.canonicalize()? != dir {
        return Err(fail("Vault folder moved"));
    }
    let check = || {
        if let Some(expected) = before {
            if path.is_symlink() || &fs::read_to_string(&path)? != expected {
                return Err(fail(format!("{key} changed on disk")));
            }
        }
        Ok(())
    };
    check()?;
    let Some(text) = after else {
        return fs::remove_file(path).map_err(fail);
    };
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    tmp.write_all(text.as_bytes())?;
    if before.is_some() {
        let permissions = fs::metadata(&path)?.permissions();
        if permissions.readonly() {
            return Err(fail(format!("{key} is read-only")));
        }
        tmp.as_file().set_permissions(permissions)?;
    }
    tmp.as_file().sync_all()?;
    check()?;
    if before.is_some() {
        tmp.persist(path).map_err(|e| e.error)?;
    } else {
        tmp.persist_noclobber(path).map_err(|e| e.error)?;
    }
    Ok(())
}

/// Apply checked file replacements, restoring previous content on failure.
pub fn save(root: &Path, before: &Files, after: &Files, changed: &[String]) -> Result<()> {
    for (i, key) in changed.iter().enumerate() {
        if let Err(reason) = replace(root, key, before.get(key), after.get(key)) {
            let mut errors = vec![reason.to_string()];
            for prior in changed[..i].iter().rev() {
                if let Err(why) = replace(root, prior, after.get(prior), before.get(prior)) {
                    errors.push(format!("Could not restore {prior}: {why}"));
                }
            }
            return Err(fail(errors.join("\n")));
        }
    }
    Ok(())
}

const ACTS: &str = "Acts.md";

#[derive(Clone, Serialize, PartialEq)]
struct Act {
    id: String,
    title: String,
    description: String,
    chapters: Vec<String>,
}

fn read_acts(raw: &str) -> Result<Vec<Act>> {
    use crate::parser::{frontmatter_field, optional_string, optional_strings, split_frontmatter};
    use saphyr::YamlOwned as Yaml;
    let (Some(Yaml::Mapping(meta)), body) = split_frontmatter(raw)? else {
        return Err(fail("Expected Acts.md frontmatter"));
    };
    if meta.len() != 1 || !body.trim().is_empty() {
        return Err(fail("Acts.md must contain only the acts list"));
    }
    let yaml = Yaml::Mapping(meta);
    let Some(Yaml::Sequence(entries)) = frontmatter_field(&yaml, "acts") else {
        return Err(fail("Expected an acts list"));
    };
    entries
        .iter()
        .map(|row| {
            let Yaml::Mapping(fields) = row else {
                return Err(fail("Expected act fields"));
            };
            let keys = ["id", "title", "description", "chapters"];
            if fields.len()
                != keys
                    .iter()
                    .filter(|key| frontmatter_field(row, key).is_some())
                    .count()
            {
                return Err(fail("Unexpected act fields"));
            }
            Ok(Act {
                id: optional_string(row, "id")?.ok_or_else(|| fail("Missing act ID"))?,
                title: optional_string(row, "title")?.ok_or_else(|| fail("Missing act title"))?,
                description: optional_string(row, "description")?.unwrap_or_default(),
                chapters: optional_strings(row, "chapters")?.unwrap_or_default(),
            })
        })
        .collect()
}

#[derive(Clone, Serialize)]
/// An item in the saved outline. Addresses are scoped to this snapshot.
pub struct Item {
    /// One-based chapter.scene.beat or a numbered act.
    pub address: String,
    /// Display name.
    pub label: String,
    /// Optional act planning notes.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(skip)]
    divider: String,
    #[serde(skip)]
    text: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    path: String,
    /// Direct descendants in reading order.
    pub children: Vec<Item>,
}

impl Item {
    fn new(address: String, label: String) -> Self {
        Self {
            address,
            label,
            description: String::new(),
            divider: String::new(),
            text: String::new(),
            path: String::new(),
            children: vec![],
        }
    }
    fn find_mut(&mut self, key: &str) -> Option<&mut Item> {
        if self.address == key {
            return Some(self);
        }
        self.children.iter_mut().find_map(|n| n.find_mut(key))
    }
    fn take(&mut self, key: &str) -> Option<Item> {
        if let Some(i) = self.children.iter().position(|n| n.address == key) {
            return Some(self.children.remove(i));
        }
        self.children.iter_mut().find_map(|n| n.take(key))
    }
    fn insert(&mut self, target: &str, item: Item, after: bool) -> Result<()> {
        let parent = if level(target) + 1 == level(&item.address) {
            target
        } else {
            &self
                .parent(target)
                .ok_or_else(|| fail("Missing destination"))?
                .address
                .clone()
        };
        let node = self
            .find_mut(parent)
            .ok_or_else(|| fail("Unknown destination"))?;
        // A blank chapter has one implicit scene. Filling it should not add an empty sibling.
        if parent == target
            && level(target) == 2
            && node.children.len() == 1
            && node.children[0].children.is_empty()
            && node.children[0].text.trim().is_empty()
        {
            node.children.clear();
        }
        let at = if parent == target {
            node.children.len()
        } else {
            node.children
                .iter()
                .position(|n| n.address == target)
                .ok_or_else(|| fail("Invalid destination"))?
                + usize::from(after)
        };
        node.children.insert(at, item);
        Ok(())
    }
    fn parent(&self, key: &str) -> Option<&Item> {
        if self.children.iter().any(|n| n.address == key) {
            return Some(self);
        }
        self.children.iter().find_map(|n| n.parent(key))
    }
}

fn level(key: &str) -> usize {
    if key == "root" {
        0
    } else if key.starts_with('a') {
        1
    } else {
        2 + key.matches('.').count()
    }
}

fn split(body: &str, number: usize) -> Result<Vec<Item>> {
    let mut scenes = Vec::new();
    let mut start = 0;
    let mut divider = "";
    let mut beats = Vec::new();
    let mut depth = 0;
    let titles = manuscript::scenes(body);
    let mut finish =
        |start: usize, end: usize, divider: &str, beats: &mut Vec<(usize, String)>| -> Result<()> {
            let i = scenes.len();
            let mut scene = Item::new(
                format!("{number}.{}", i + 1),
                titles
                    .get(i)
                    .ok_or_else(|| fail("Invalid scene"))?
                    .title
                    .clone(),
            );
            scene.divider = divider.to_owned();
            let mut cursor = start;
            for (offset, label) in beats.drain(..) {
                let part = body[cursor..offset].to_string();
                if let Some(last) = scene.children.last_mut() {
                    last.text = part
                } else {
                    scene.text = part
                }
                scene.children.push(Item::new(
                    format!("{}.{}", scene.address, scene.children.len() + 1),
                    label,
                ));
                cursor = offset;
            }
            let part = body[cursor..end].to_string();
            if let Some(last) = scene.children.last_mut() {
                last.text = part
            } else {
                scene.text = part
            }
            scenes.push(scene);
            Ok(())
        };
    for (event, r) in Parser::new(body).into_offset_iter() {
        match event {
            Event::Start(tag) => {
                if depth == 0 && matches!(tag, Tag::HtmlBlock) {
                    let raw = body[r.clone()].trim();
                    if let Some(value) = raw
                        .strip_prefix("<!-- beat:")
                        .and_then(|v| v.strip_suffix("-->"))
                    {
                        if value.contains("-->") {
                            return Err(fail("Separate beat comments onto individual lines"));
                        }
                        let label = if value.starts_with(['\r', '\n']) {
                            let yaml = format!("---\n{value}\n---\n");
                            crate::parser::split_frontmatter(&yaml)?
                                .0
                                .and_then(|m| {
                                    m.as_mapping_get("label")
                                        .and_then(|v| v.as_str())
                                        .map(str::to_owned)
                                })
                                .ok_or_else(|| fail("Missing beat label"))?
                        } else {
                            value
                                .split('|')
                                .next()
                                .unwrap_or_default()
                                .trim()
                                .to_owned()
                        };
                        beats.push((r.start, label));
                    }
                }
                depth += 1
            }
            Event::End(_) => depth -= 1,
            Event::Rule if depth == 0 => {
                finish(start, r.start, divider, &mut beats)?;
                divider = &body[r.clone()];
                start = r.end
            }
            _ => {}
        }
    }
    finish(start, body.len(), divider, &mut beats)?;
    Ok(scenes)
}

fn render(scenes: &[Item], nl: &str) -> Result<String> {
    let mut body = String::new();
    for (i, scene) in scenes.iter().enumerate() {
        if i > 0 {
            if !body.ends_with('\n') {
                body.push_str(nl);
            }
            if !body.ends_with(&format!("{nl}{nl}")) {
                body.push_str(nl);
            }
            let rule = scene.divider.trim_end_matches(['\r', '\n']);
            body.push_str(if rule.is_empty() { "---" } else { rule });
            body.push_str(nl);
            if !scene.text.starts_with(['\r', '\n']) {
                body.push_str(nl);
            }
        }
        body.push_str(&scene.text);
        for beat in &scene.children {
            if !body.is_empty() && !body.ends_with(&format!("{nl}{nl}")) {
                if !body.ends_with('\n') {
                    body.push_str(nl)
                }
                body.push_str(nl)
            }
            body.push_str(&beat.text);
        }
    }
    let parsed = split(&body, 1)?;
    if parsed.len() != scenes.len()
        || parsed.iter().zip(scenes).any(|(a, b)| {
            a.children
                .iter()
                .map(|n| &n.label)
                .ne(b.children.iter().map(|n| &n.label))
        })
    {
        return Err(fail(
            "Markdown would hide a scene or beat. Check open fences and HTML blocks.",
        ));
    }
    Ok(body)
}

// Match the editor's additive policy. A source list can include manual planning
// entries, so removing the last mention only unlocks the property.
fn linked_header(root: &Path, mut header: String, body: &str, nl: &str) -> Result<String> {
    use crate::parser::{extract_wikilinks, optional_strings, split_frontmatter, story_markers};
    let mut links = extract_wikilinks(body);
    for (_, value) in story_markers(body) {
        links.extend(extract_wikilinks(value));
    }
    if links.is_empty() || root.join("StoryBible").is_symlink() {
        return Ok(header);
    }
    let mut catalog = crate::health::Catalog::default();
    for kind in ["Characters", "Places", "Items"] {
        let dir = root.join("StoryBible").join(kind);
        if dir.is_symlink() || !dir.try_exists()? {
            continue;
        }
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let path = entry.path();
            if entry.file_type()?.is_file()
                && path
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("md"))
            {
                let key = format!("StoryBible/{kind}/{}", entry.file_name().to_string_lossy());
                catalog.add(
                    &key,
                    fs::read_to_string(path)?.trim_start_matches('\u{feff}'),
                )?;
            }
        }
    }
    let (meta, _) = split_frontmatter(&header)?;
    for field in ["characters", "places"] {
        let mut missing = links
            .iter()
            .filter_map(|name| catalog.chapter_entry(name))
            .filter_map(|(name, key)| (key == field).then_some(name))
            .collect::<std::collections::BTreeSet<_>>();
        if missing.is_empty() {
            continue;
        }
        let existing = meta
            .as_ref()
            .map(|m| optional_strings(m, field))
            .transpose()?
            .flatten();
        for entry in existing.iter().flatten() {
            let names = extract_wikilinks(entry);
            if let Some((name, _)) = catalog.chapter_entry(names.first().unwrap_or(entry)) {
                missing.remove(name);
            }
        }
        if missing.is_empty() {
            continue;
        }
        let added = missing
            .iter()
            .map(|n| format!("[[{n}]]"))
            .collect::<Vec<_>>();
        let flow = serde_json::to_string(&added).map_err(fail)?;
        if header.is_empty() {
            header = format!("---{nl}---{nl}")
        }
        if existing.is_none() {
            let at = header
                .find('\n')
                .ok_or_else(|| fail("Invalid chapter header"))?
                + 1;
            header.insert_str(at, &format!("{field}: {flow}{nl}"));
        } else {
            let prefix = format!("{field}:");
            let offset = header
                .find(&format!("\n{prefix}"))
                .ok_or_else(|| fail(format!("Check {field} list formatting")))?
                + 1
                + prefix.len();
            let line = header[offset..].lines().next().unwrap_or_default();
            if line.trim_start().starts_with('[') {
                let at = offset + line.find('[').ok_or_else(|| fail("Missing list"))? + 1;
                header.insert_str(at, &format!("{}, ", &flow[1..flow.len() - 1]));
            } else if line.trim().is_empty() || line.trim_start().starts_with('#') {
                let at = offset
                    + header[offset..]
                        .find('\n')
                        .ok_or_else(|| fail("Invalid list"))?
                    + 1;
                let next = header[at..]
                    .lines()
                    .find(|l| l.trim_start().starts_with('-'))
                    .ok_or_else(|| fail("Expected list items"))?;
                let indent = &next[..next.len() - next.trim_start().len()];
                let mut rows = String::new();
                for value in &added {
                    rows.push_str(&format!(
                        "{indent}- {}{nl}",
                        serde_json::to_string(value).map_err(fail)?
                    ))
                }
                header.insert_str(at, &rows);
            } else {
                return Err(fail(format!("Check {field} list formatting")));
            }
        }
        let check = split_frontmatter(&header)?
            .0
            .ok_or_else(|| fail("Missing header"))?;
        let mut expected = added;
        expected.extend(existing.unwrap_or_default());
        if optional_strings(&check, field)?.as_ref() != Some(&expected) {
            return Err(fail("Could not preserve chapter links"));
        }
    }
    Ok(header)
}

fn positioned(header: &str, number: usize, nl: &str) -> Result<String> {
    let field = format!("position: {number}");
    if header.is_empty() {
        return Ok(format!("---{nl}{field}{nl}---{nl}"));
    }
    let mut out = String::new();
    let mut found = false;
    for line in header.split_inclusive('\n') {
        if let Some(value) = line.strip_prefix("position:") {
            if found
                || value
                    .split('#')
                    .next()
                    .unwrap_or_default()
                    .trim()
                    .parse::<i64>()
                    .is_err()
            {
                return Err(fail("Expected a single integer position"));
            }
            found = true;
            out.push_str(&field);
            if let Some((_, comment)) = value.split_once('#') {
                out.push_str(" #");
                out.push_str(comment.trim_end_matches(['\r', '\n']))
            }
            out.push_str(nl)
        } else {
            out.push_str(line)
        }
    }
    if !found {
        out.insert_str(
            header.find('\n').ok_or_else(|| fail("Invalid header"))? + 1,
            &format!("{field}{nl}"),
        )
    }
    Ok(out)
}

/// A checked, reversible manuscript transaction.
#[derive(Clone)]
pub struct Book {
    root: std::path::PathBuf,
    before: Files,
    after: Files,
    acts: Vec<Act>,
    tree: Item,
}
impl Book {
    /// Load saved Markdown and optional act membership.
    pub fn load(root: &Path) -> Result<Self> {
        if root.join("Chapters").is_symlink() || root.join(ACTS).is_symlink() {
            return Err(fail("Linked manuscript path"));
        }
        let mut before = Files::new();
        let acts: Vec<Act> = if root.join(ACTS).try_exists()? {
            let raw = fs::read_to_string(root.join(ACTS))?;
            let list = read_acts(&raw)?;
            before.insert(ACTS.into(), raw);
            list
        } else {
            vec![]
        };
        let mut ids = std::collections::HashSet::new();
        let mut members = std::collections::HashSet::new();
        for act in &acts {
            if uuid::Uuid::parse_str(&act.id).is_err()
                || !ids.insert(&act.id)
                || act.title.trim().is_empty()
                || act.chapters.iter().any(|path| !members.insert(path))
            {
                return Err(fail(
                    "Check duplicate chapters, act titles and IDs in Acts.md",
                ));
            }
        }
        let mut tree = Item::new("root".into(), "Manuscript".into());
        for (i, a) in acts.iter().enumerate() {
            let mut node = Item::new(format!("a{}", i + 1), a.title.clone());
            node.path = a.id.clone();
            node.description = a.description.clone();
            tree.children.push(node)
        }
        let mut loose = Item::new("a0".into(), "Unassigned chapters".into());
        let mut last = 0;
        for (i, c) in manuscript::chapters(root, false)?.into_iter().enumerate() {
            let raw = fs::read_to_string(root.join(&c.path))?;
            let (nav, body, _) = navigation_document(raw.trim_start_matches('\u{feff}'))?;
            if nav.position != c.position || nav.id != c.id {
                return Err(fail("Chapter changed during loading"));
            }
            let mut chapter = Item::new((i + 1).to_string(), c.title);
            chapter.path = c.path.clone();
            chapter.children = split(body, i + 1)?;
            before.insert(c.path.clone(), raw);
            if let Some(index) = acts.iter().position(|a| a.chapters.contains(&c.path)) {
                if index < last {
                    return Err(fail("Act order conflicts with chapter positions"));
                }
                last = index;
                tree.children[index].children.push(chapter)
            } else if !acts.is_empty() && i > 0 && !tree.children[last].children.is_empty() {
                tree.children[last].children.push(chapter)
            } else {
                loose.children.push(chapter)
            }
        }
        tree.children.insert(0, loose);
        Ok(Self {
            root: root.to_owned(),
            after: before.clone(),
            before,
            acts,
            tree,
        })
    }
    /// Outline for choosing move targets.
    pub fn outline(&self) -> &Item {
        &self.tree
    }
    /// Check for stale editor membership.
    pub fn chapter_count(&self) -> usize {
        self.before.len() - usize::from(self.before.contains_key(ACTS))
    }
    /// Whether a previous transaction is still safe to undo.
    pub fn matches_result(&self, prior: &Self) -> bool {
        self.before == prior.after
    }
    /// Original chapter bytes for checking editor snapshots.
    pub fn original(&self, path: &str) -> Option<&str> {
        self.before.get(path).map(String::as_str)
    }
    /// Add an empty grouping without touching chapters.
    pub fn add_act(&mut self, title: &str, description: &str) -> Result<()> {
        if title.trim().is_empty() {
            return Err(fail("Enter an act title"));
        }
        self.acts.push(Act {
            id: uuid::Uuid::new_v4().to_string(),
            title: title.trim().into(),
            description: description.into(),
            chapters: vec![],
        });
        self.write_acts()
    }
    fn write_acts(&mut self) -> Result<()> {
        let mut raw = String::from("---\nacts:\n");
        for act in &self.acts {
            let title = serde_json::to_string(&act.title).map_err(fail)?;
            let description = serde_json::to_string(&act.description).map_err(fail)?;
            let chapters = serde_json::to_string(&act.chapters).map_err(fail)?;
            raw.push_str(&format!("  - id: {}\n    title: {title}\n    description: {description}\n    chapters: {chapters}\n",act.id));
        }
        raw.push_str("---\n");
        if read_acts(&raw)? != self.acts {
            return Err(fail("Could not serialize acts"));
        }
        self.after.insert(ACTS.into(), raw);
        Ok(())
    }
    /// Move before or after a sibling, or append to a parent.
    pub fn relocate(&mut self, source: &str, target: &str, after: bool) -> Result<()> {
        let depth = level(source);
        if source == target
            || source == "a0"
            || source == "root"
            || (target == "a0" && depth == 1)
            || !(level(target) == depth || level(target) + 1 == depth)
        {
            return Err(fail("Choose a sibling or direct parent"));
        }
        let item = self
            .tree
            .take(source)
            .ok_or_else(|| fail("Missing source"))?;
        self.tree.insert(target, item, after)?;
        let mut number = 0;
        let mut acts = vec![];
        for group in &mut self.tree.children {
            if depth <= 2 && group.address != "a0" {
                let mut act = self
                    .acts
                    .iter()
                    .find(|a| a.id == group.path)
                    .cloned()
                    .ok_or_else(|| fail("Unknown act"))?;
                act.chapters = group.children.iter().map(|c| c.path.clone()).collect();
                acts.push(act)
            }
            for chapter in &mut group.children {
                number += 1;
                let raw = &self.before[&chapter.path];
                let text = raw.trim_start_matches('\u{feff}');
                let (nav, old, _) = navigation_document(text)?;
                let nl = if text.contains("\r\n") { "\r\n" } else { "\n" };
                let mut header = text[..text.len() - old.len()].to_string();
                let mut body = old.to_string();
                if depth <= 2 {
                    if nav.position != Some(number as i64) {
                        header = positioned(&header, number, nl)?
                    }
                } else if [source, target]
                    .iter()
                    .any(|s| s.split('.').next() == Some(chapter.address.as_str()))
                {
                    if chapter.children.is_empty() {
                        chapter.children = split("", number)?
                    }
                    body = render(&chapter.children, nl)?;
                    if source.split('.').next() != target.split('.').next()
                        && target.split('.').next() == Some(chapter.address.as_str())
                    {
                        header = linked_header(&self.root, header, &body, nl)?;
                    }
                } else {
                    continue;
                }
                if !header.is_empty() && !header.ends_with('\n') && !body.is_empty() {
                    header.push_str(nl)
                }
                let updated = format!("{header}{body}");
                let (new, check, _) = navigation_document(&updated)?;
                if check != body
                    || new.id != nav.id
                    || new.title != nav.title
                    || (depth <= 2 && new.position != Some(number as i64))
                {
                    return Err(fail("Move would change chapter metadata"));
                }
                self.after.insert(
                    chapter.path.clone(),
                    format!("{}{updated}", &raw[..raw.len() - text.len()]),
                );
            }
        }
        if depth <= 2 && acts != self.acts {
            self.acts = acts;
            self.write_acts()?
        }
        Ok(())
    }
    /// Files affected by this plan.
    pub fn changed(&self) -> Vec<String> {
        self.after
            .keys()
            .filter(|k| self.before.get(*k) != self.after.get(*k))
            .cloned()
            .collect()
    }
    /// Commit or undo, refusing to overwrite intervening edits.
    pub fn apply(&self, root: &Path, undo: bool) -> Result<()> {
        let (from, to) = if undo {
            (&self.after, &self.before)
        } else {
            (&self.before, &self.after)
        };
        if Self::load(root)?.before != *from {
            return Err(fail("Manuscript changed. Reopen Organize to refresh."));
        }
        save(root, from, to, &self.changed())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cross_file_undo_requires_matching_snapshots() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path().canonicalize()?;
        fs::create_dir(root.join("Chapters"))?;
        let a = root.join("Chapters/1.md");
        let b = root.join("Chapters/2.md");
        let first="\u{feff}---\r\ntitle: Alpha\r\n---\r\n<!-- scene: ID: alpha -->\r\n\r\n<!-- beat: Hello -->\r\n\r\nHi!";
        fs::write(&a, first)?;
        fs::write(&b, "")?;
        let mut book = Book::load(&root)?;
        book.relocate("1.1", "2", false)?;
        book.apply(&root, false)?;
        assert_eq!(
            fs::read_to_string(&a)?,
            "\u{feff}---\r\ntitle: Alpha\r\n---\r\n"
        );
        let moved = fs::read_to_string(&b)?;
        assert!(moved.starts_with("<!-- scene: ID: alpha -->"));
        fs::write(&b, "Other edit")?;
        assert!(book.apply(&root, true).is_err());
        assert_eq!(fs::read_to_string(&b)?, "Other edit");
        fs::write(&b, moved)?;
        book.apply(&root, true)?;
        assert_eq!(fs::read_to_string(a)?, first);
        assert_eq!(fs::read_to_string(b)?, "");
        Ok(())
    }

    #[test]
    fn reject_hidden_beats_and_ignore_examples() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path().canonicalize()?;
        fs::create_dir(root.join("Chapters"))?;
        fs::write(root.join("Chapters/a.md"),"~~~\n<!-- beat: code -->\n~~~\n\n> <!-- beat: quote -->\n\n<!-- beat: true -->\n\nHello")?;
        fs::write(root.join("Chapters/b.md"), "~~~\nunclosed")?;
        let mut book = Book::load(&root)?;
        assert_eq!(
            book.tree.children[0].children[0].children[0].children.len(),
            1
        );
        assert!(book.relocate("1.1.1", "2.1", false).is_err());
        Ok(())
    }
}
