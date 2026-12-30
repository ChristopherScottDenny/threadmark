use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};
use saphyr::ScalarStyle;
use saphyr::{ScalarOwned as Scalar, YamlOwned as Yaml};
use saphyr_parser::{Event as YamlEvent, EventReceiver, Parser as YamlParser, Tag as YamlTag};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

use crate::entity::EntityKind;
use crate::error::{Result, ThreadmarkError};

/// Counts words in a Markdown document, excluding optional YAML frontmatter.
///
/// Frontmatter is recognized only when the first line is exactly `---`, with
/// LF or CRLF line endings. Its closing line must be exactly `---` or `...`
/// (and may end at EOF). The YAML must contain exactly one mapping document;
/// whitespace-only frontmatter is also accepted. Missing delimiters, invalid,
/// non-mapping or multi-document YAML return [`ThreadmarkError::Parse`].
/// Frontmatter that exceeds resource limits also returns a parse error.
/// Metadata is otherwise ignored.
///
/// A word is a maximal run of Unicode [`char::is_alphanumeric`] characters.
/// Non-alphanumeric characters and Markdown block boundaries separate words.
/// Inline formatting does not break adjacency:
/// `inter**nation**al` is one word. Link labels, image alt text, inline code
/// and code block contents are counted; link destinations and titles are not.
/// Markdown is parsed with pulldown-cmark's default CommonMark options, without
/// special wikilink handling.
///
/// Raw HTML is not interpreted: HTML events are ignored, including entire HTML
/// blocks, while ordinary Markdown text between inline HTML tags is counted.
/// Ignored inline HTML does not break adjacency.
///
/// # Examples
///
/// ```
/// use threadmark_core::parser::count_words;
///
/// let chapter = "---\ntitle: Secret title\n---\ninter**nation**al [story](url)!";
/// assert_eq!(count_words(chapter).unwrap(), 2);
/// assert_eq!(count_words("can't 東京42").unwrap(), 3);
/// ```
pub fn count_words(markdown: &str) -> Result<usize> {
    body_and_word_count(markdown).map(|(_, words)| words)
}

/// Return the Markdown body and its word count, excluding leading YAML from both.
pub fn body_and_word_count(markdown: &str) -> Result<(&str, usize)> {
    let body = without_frontmatter(markdown)?;
    Ok((body, count_body_words(body)))
}

/// Optional navigation fields from an existing vault document.
#[derive(Clone, Default, Serialize)]
pub struct Navigation {
    /// Display name, falling back to the file name in the client.
    pub title: Option<String>,
    /// Stable document identifier.
    pub id: Option<String>,
    /// Sort order within the parent.
    pub position: Option<i64>,
}

/// Read navigation fields and prose together so YAML is parsed only once.
pub fn navigation_document(markdown: &str) -> Result<(Navigation, &str, usize)> {
    let (meta, body) = split_frontmatter(markdown)?;
    let navigation = meta
        .map(|yaml| {
            let field = |key: &str| {
                yaml.as_mapping_get(key)
                    .and_then(Yaml::as_str)
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_owned)
            };
            Navigation {
                title: field("title"),
                id: field("id"),
                position: yaml.as_mapping_get("position").and_then(Yaml::as_integer),
            }
        })
        .unwrap_or_default();
    Ok((navigation, body, count_body_words(body)))
}

fn count_body_words(body: &str) -> usize {
    let mut count = 0;
    let mut in_word = false;

    for event in Parser::new(body) {
        match event {
            Event::Text(text) | Event::Code(text) => {
                for ch in text.chars() {
                    if ch.is_alphanumeric() {
                        if !in_word {
                            count += 1;
                        }
                        in_word = true;
                    } else {
                        in_word = false;
                    }
                }
            }
            Event::Start(tag) => {
                if !is_inline(tag.to_end()) {
                    in_word = false;
                }
            }
            Event::End(tag) => {
                if !is_inline(tag) {
                    in_word = false;
                }
            }
            Event::InlineHtml(_) => {}
            _ => in_word = false,
        }
    }

    count
}

fn is_inline(tag: TagEnd) -> bool {
    matches!(
        tag,
        TagEnd::Emphasis | TagEnd::Strong | TagEnd::Strikethrough | TagEnd::Link | TagEnd::Image
    )
}

fn without_frontmatter(markdown: &str) -> Result<&str> {
    Ok(split_frontmatter(markdown)?.1)
}

pub(crate) fn split_frontmatter(markdown: &str) -> Result<(Option<Yaml>, &str)> {
    let mut lines = markdown.split_inclusive('\n');
    let first = lines.next().unwrap_or("");
    if line_content(first) != "---" {
        return Ok((None, markdown));
    }

    let start = first.len();
    let mut offset = start;
    for line in lines {
        if matches!(line_content(line), "---" | "...") {
            let yaml = &markdown[start..offset];
            let metadata = if yaml.trim().is_empty() {
                Yaml::Mapping(Default::default())
            } else {
                if yaml.len() > MAX_FRONTMATTER_BYTES {
                    return Err(ThreadmarkError::Parse(
                        "frontmatter exceeds resource limits".into(),
                    ));
                }
                let mut loader = FrontmatterLoader::default();
                let mut parser = YamlParser::new_from_str(yaml);
                loop {
                    let (event, _) = parser
                        .next_event()
                        .ok_or_else(|| ThreadmarkError::Parse("unexpected end of YAML".into()))?
                        .map_err(|_| {
                            ThreadmarkError::Parse("frontmatter must be valid YAML".into())
                        })?;
                    let end = event == YamlEvent::StreamEnd;
                    loader.on_event(event);
                    if loader.invalid {
                        return Err(ThreadmarkError::Parse(
                            "frontmatter is invalid or exceeds resource limits".into(),
                        ));
                    }
                    if end {
                        break;
                    }
                }
                match loader.documents.as_slice() {
                    [Yaml::Mapping(_)] => loader.documents.into_iter().next().ok_or_else(|| {
                        ThreadmarkError::Parse("frontmatter must contain a YAML mapping".into())
                    })?,
                    _ => {
                        return Err(ThreadmarkError::Parse(
                            "frontmatter must contain exactly one YAML mapping".into(),
                        ))
                    }
                }
            };
            return Ok((Some(metadata), &markdown[offset + line.len()..]));
        }
        offset += line.len();
    }
    Err(ThreadmarkError::Parse(
        "frontmatter is missing a closing delimiter".into(),
    ))
}

// Limits apply to cumulative construction, including all anchor and alias clones.
const MAX_FRONTMATTER_BYTES: usize = 8 * 1024 * 1024;
const MAX_EXPANDED_BYTES: usize = 8 * 1024 * 1024;
const MAX_EXPANDED_NODES: usize = 100_000;
const MAX_DEPTH: usize = 128;
const MAX_NUMERIC_DIGITS: usize = 256;

#[derive(Clone, Copy, Default)]
struct Cost {
    nodes: usize,
    bytes: usize,
}

impl Cost {
    fn node(bytes: usize) -> Self {
        Self {
            nodes: 1,
            bytes: bytes.saturating_add(128),
        }
    }

    fn add(&mut self, other: Self) {
        self.nodes = self.nodes.saturating_add(other.nodes);
        self.bytes = self.bytes.saturating_add(other.bytes);
    }
}

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
enum NodeIdentity {
    Scalar(Yaml, Option<String>),
    Sequence(Option<String>, Vec<NodeIdentity>),
    Mapping(Option<String>, BTreeMap<NodeIdentity, NodeIdentity>),
    Alias(usize),
}

#[derive(Clone)]
struct Node {
    value: Yaml,
    identity: NodeIdentity,
    cost: Cost,
    depth: usize,
}

#[derive(Default)]
struct FrontmatterLoader {
    documents: Vec<Yaml>,
    stack: Vec<(Node, usize, Option<Node>)>,
    anchors: HashMap<usize, Node>,
    root: Option<Node>,
    used: Cost,
    invalid: bool,
}

impl FrontmatterLoader {
    fn charge(&mut self, cost: Cost) -> bool {
        self.used.add(cost);
        if self.used.nodes > MAX_EXPANDED_NODES || self.used.bytes > MAX_EXPANDED_BYTES {
            self.invalid = true;
            false
        } else {
            true
        }
    }

    fn insert(&mut self, node: Node, anchor: usize) {
        if anchor != 0 {
            if !self.charge(node.cost) {
                return;
            }
            self.anchors.insert(anchor, node.clone());
        }
        match self.stack.last_mut() {
            Some((parent, _, key)) => {
                let depth = node.depth.saturating_add(1);
                if depth > MAX_DEPTH {
                    self.invalid = true;
                    return;
                }
                parent.depth = parent.depth.max(depth);
                match (&mut parent.value, &mut parent.identity) {
                    (Yaml::Sequence(values), NodeIdentity::Sequence(_, identities)) => {
                        parent.cost.add(node.cost);
                        values.push(node.value);
                        identities.push(node.identity);
                    }
                    (Yaml::Mapping(mapping), NodeIdentity::Mapping(_, identities)) => {
                        if let Some(key) = key.take() {
                            parent.cost.add(key.cost);
                            parent.cost.add(node.cost);
                            mapping.insert(key.value, node.value);
                            identities.insert(key.identity, node.identity);
                        } else if identities.contains_key(&node.identity) {
                            self.invalid = true;
                        } else {
                            *key = Some(node);
                        }
                    }
                    _ => self.invalid = true,
                }
            }
            None => {
                if self.root.replace(node).is_some() {
                    self.invalid = true;
                }
            }
        }
    }
}

impl EventReceiver<'_> for FrontmatterLoader {
    fn on_event(&mut self, event: YamlEvent) {
        if self.invalid {
            return;
        }
        match event {
            YamlEvent::DocumentStart(_) => {
                self.anchors.clear();
                self.root = None;
            }
            YamlEvent::DocumentEnd => match self.root.take() {
                Some(root) if self.stack.is_empty() => self.documents.push(root.value),
                _ => self.invalid = true,
            },
            YamlEvent::SequenceStart(anchor, tag) => {
                self.invalid |= incompatible_collection_tag(tag.as_deref(), "seq");
                let tag = identity_tag(tag.as_deref());
                let cost = Cost::node(tag.as_ref().map_or(0, String::len));
                if self.invalid || self.stack.len() >= MAX_DEPTH || !self.charge(cost) {
                    self.invalid = true;
                    return;
                }
                self.stack.push((
                    Node {
                        value: Yaml::Sequence(Vec::new()),
                        identity: NodeIdentity::Sequence(tag, Vec::new()),
                        cost,
                        depth: 1,
                    },
                    anchor,
                    None,
                ));
            }
            YamlEvent::MappingStart(anchor, tag) => {
                self.invalid |= incompatible_collection_tag(tag.as_deref(), "map");
                let tag = identity_tag(tag.as_deref());
                let cost = Cost::node(tag.as_ref().map_or(0, String::len));
                if self.invalid || self.stack.len() >= MAX_DEPTH || !self.charge(cost) {
                    self.invalid = true;
                    return;
                }
                self.stack.push((
                    Node {
                        value: Yaml::Mapping(Default::default()),
                        identity: NodeIdentity::Mapping(tag, BTreeMap::new()),
                        cost,
                        depth: 1,
                    },
                    anchor,
                    None,
                ));
            }
            YamlEvent::SequenceEnd | YamlEvent::MappingEnd => {
                if let Some((value, anchor, key)) = self.stack.pop() {
                    if key.is_some() {
                        self.invalid = true;
                    } else {
                        self.insert(value, anchor);
                    }
                } else {
                    self.invalid = true;
                }
            }
            YamlEvent::Scalar(value, style, anchor, tag) => {
                let identity_tag = identity_tag(tag.as_deref());
                let mut cost = Cost::node(
                    value
                        .len()
                        .saturating_mul(4)
                        .saturating_add(identity_tag.as_ref().map_or(0, String::len)),
                );
                if (core_tag(tag.as_deref()) == Some("int")
                    || (tag.is_none() && style == ScalarStyle::Plain))
                    && value.len() > 19
                    && (value
                        .strip_prefix("0x")
                        .is_some_and(|s| s.bytes().all(|b| b.is_ascii_hexdigit()))
                        || value
                            .strip_prefix("0o")
                            .is_some_and(|s| s.bytes().all(|b| (b'0'..=b'7').contains(&b))))
                {
                    cost.bytes = cost
                        .bytes
                        .saturating_add(value.len().saturating_mul(value.len()));
                }
                if !self.charge(cost) {
                    return;
                }
                if let Some(value) = resolve_scalar(value.into_owned(), style, tag.as_deref()) {
                    let identity = NodeIdentity::Scalar(value.clone(), identity_tag);
                    self.insert(
                        Node {
                            value,
                            identity,
                            cost,
                            depth: 1,
                        },
                        anchor,
                    );
                } else {
                    self.invalid = true;
                }
            }
            YamlEvent::Alias(anchor) => {
                if let Some(cost) = self.anchors.get(&anchor).map(|node| node.cost) {
                    if self.charge(cost) {
                        if let Some(node) = self.anchors.get(&anchor) {
                            let node = node.clone();
                            self.insert(node, 0);
                        }
                    }
                } else if self.stack.iter().any(|(_, id, _)| *id == anchor) {
                    let cost = Cost::node(0);
                    if self.charge(cost) {
                        self.insert(
                            Node {
                                value: Yaml::Alias(anchor),
                                identity: NodeIdentity::Alias(anchor),
                                cost,
                                depth: 1,
                            },
                            0,
                        );
                    }
                } else {
                    self.invalid = true;
                }
            }
            YamlEvent::Nothing | YamlEvent::StreamStart | YamlEvent::StreamEnd => {}
        }
    }
}

fn core_tag(tag: Option<&YamlTag>) -> Option<&str> {
    let tag = tag?;
    if tag.handle == "tag:yaml.org,2002:" {
        Some(&tag.suffix)
    } else if tag.handle.is_empty() {
        tag.suffix.strip_prefix("tag:yaml.org,2002:")
    } else {
        None
    }
}

fn identity_tag(tag: Option<&YamlTag>) -> Option<String> {
    let tag = tag?;
    if matches!(
        core_tag(Some(tag)),
        Some("str" | "null" | "bool" | "int" | "float" | "seq" | "map")
    ) || (tag.handle.is_empty() && tag.suffix == "!")
    {
        None
    } else {
        Some(format!("{}{}", tag.handle, tag.suffix))
    }
}

fn incompatible_collection_tag(tag: Option<&YamlTag>, expected: &str) -> bool {
    matches!(
        core_tag(tag),
        Some("str" | "null" | "bool" | "int" | "float" | "seq" | "map")
    ) && core_tag(tag) != Some(expected)
}

// Preserve exact numeric identities for duplicate keys, including integers
// beyond i64 and decimals that round to the same f64.
fn numeric_key(text: String) -> Yaml {
    Yaml::Representation(text, ScalarStyle::Plain, None)
}

fn resolve_scalar(value: String, style: ScalarStyle, tag: Option<&YamlTag>) -> Option<Yaml> {
    match core_tag(tag) {
        Some("str") => Some(Yaml::Value(Scalar::String(value))),
        Some("null") => is_null(&value).then_some(Yaml::Value(Scalar::Null)),
        Some("bool") => parse_bool(&value).map(|v| Yaml::Value(Scalar::Boolean(v))),
        Some("int") => parse_integer(&value).ok().flatten(),
        Some("float") => normalize_float(&value).map(numeric_key),
        Some("map" | "seq") => None,
        _ if tag.is_some() || style != ScalarStyle::Plain => {
            Some(Yaml::Value(Scalar::String(value)))
        }
        _ if is_null(&value) => Some(Yaml::Value(Scalar::Null)),
        _ if parse_bool(&value).is_some() => {
            parse_bool(&value).map(|v| Yaml::Value(Scalar::Boolean(v)))
        }
        _ => match parse_integer(&value) {
            Ok(Some(integer)) => Some(integer),
            Err(()) => None,
            Ok(None) if is_float(&value) => normalize_float(&value).map(numeric_key),
            Ok(None) => Some(Yaml::Value(Scalar::String(value))),
        },
    }
}

fn is_null(value: &str) -> bool {
    matches!(value, "" | "~" | "null" | "Null" | "NULL")
}

fn parse_bool(value: &str) -> Option<bool> {
    match value {
        "true" | "True" | "TRUE" => Some(true),
        "false" | "False" | "FALSE" => Some(false),
        _ => None,
    }
}

fn parse_integer(value: &str) -> std::result::Result<Option<Yaml>, ()> {
    let (digits, radix) = if let Some(digits) = value.strip_prefix("0o") {
        (digits, 8)
    } else if let Some(digits) = value.strip_prefix("0x") {
        (digits, 16)
    } else {
        (value.strip_prefix(['+', '-']).unwrap_or(value), 10)
    };
    if digits.is_empty() || !digits.chars().all(|c| c.is_digit(radix)) {
        return Ok(None);
    }
    if digits.len() > MAX_NUMERIC_DIGITS {
        return Err(());
    }
    let integer = if radix == 10 {
        value.parse::<i64>()
    } else {
        i64::from_str_radix(digits, radix)
    };
    if let Ok(integer) = integer {
        return Ok(Some(Yaml::Value(Scalar::Integer(integer))));
    }
    if radix == 10 {
        let digits = digits.trim_start_matches('0');
        let sign = if value.starts_with('-') { "-" } else { "" };
        return Ok(Some(numeric_key(format!("int:{sign}{digits}"))));
    }
    let mut decimal = vec![0_u8];
    for digit in digits.bytes() {
        let digit = char::from(digit).to_digit(radix).ok_or(())?;
        let mut carry = digit;
        for place in &mut decimal {
            let n = u32::from(*place) * radix + carry;
            *place = (n % 10) as u8;
            carry = n / 10;
        }
        while carry != 0 {
            decimal.push((carry % 10) as u8);
            carry /= 10;
        }
    }
    let sign = if value.starts_with('-') { "-" } else { "" };
    let digits: String = decimal
        .iter()
        .rev()
        .map(|digit| char::from(b'0' + digit))
        .collect();
    Ok(Some(numeric_key(format!("int:{sign}{digits}"))))
}

fn normalize_float(value: &str) -> Option<String> {
    if !is_float(value) || value.len() > MAX_NUMERIC_DIGITS {
        return None;
    }
    let unsigned = value.strip_prefix(['+', '-']).unwrap_or(value);
    let sign = if value.starts_with('-') { "-" } else { "" };
    if unsigned.eq_ignore_ascii_case(".inf") {
        return Some(format!("float:{sign}.inf"));
    }
    if unsigned.eq_ignore_ascii_case(".nan") {
        return Some("float:.nan".into());
    }
    let (mantissa, exponent) = match unsigned.split_once(['e', 'E']) {
        Some((mantissa, exponent)) => (mantissa, exponent.parse::<i64>().ok()?),
        None => (unsigned, 0),
    };
    let (before, after) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let digits = format!("{before}{after}");
    let significant = digits.trim_start_matches('0');
    if significant.is_empty() {
        return Some("float:0".into());
    }
    let trimmed = significant.trim_end_matches('0');
    let trailing = significant.len() - trimmed.len();
    let exponent = exponent
        .checked_sub(i64::try_from(after.len()).ok()?)?
        .checked_add(i64::try_from(trailing).ok()?)?;
    Some(format!("float:{sign}{trimmed}e{exponent}"))
}

fn is_float(value: &str) -> bool {
    if matches!(
        value,
        ".inf"
            | ".Inf"
            | ".INF"
            | "+.inf"
            | "+.Inf"
            | "+.INF"
            | "-.inf"
            | "-.Inf"
            | "-.INF"
            | ".nan"
            | ".NaN"
            | ".NAN"
    ) {
        return true;
    }
    let unsigned = value.strip_prefix(['+', '-']).unwrap_or(value);
    let (mantissa, exponent) = match unsigned.split_once(['e', 'E']) {
        Some((mantissa, exponent)) => (mantissa, Some(exponent)),
        None => (unsigned, None),
    };
    if let Some(exponent) = exponent {
        let digits = exponent.strip_prefix(['+', '-']).unwrap_or(exponent);
        if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
            return false;
        }
    }
    let mut parts = mantissa.split('.');
    let before = parts.next().unwrap_or("");
    let after = parts.next();
    parts.next().is_none()
        && (!before.is_empty() || after.is_some_and(|s| !s.is_empty()))
        && before.bytes().all(|b| b.is_ascii_digit())
        && after.is_none_or(|s| s.bytes().all(|b| b.is_ascii_digit()))
}

fn line_content(line: &str) -> &str {
    match line.strip_suffix('\n') {
        Some(line) => line.strip_suffix('\r').unwrap_or(line),
        None => line,
    }
}

/// Chapter metadata. Missing or null fields are represented by `None`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChapterFrontmatter {
    /// Chapter title.
    pub title: Option<String>,
    /// Author-defined drafting or revision stage.
    pub status: Option<String>,
    /// Point-of-view character.
    pub pov: Option<String>,
    /// Chapter location.
    pub location: Option<String>,
    /// Character references.
    pub characters: Option<Vec<String>>,
    /// Place references.
    pub places: Option<Vec<String>>,
    /// Chapter tags.
    pub tags: Option<Vec<String>>,
    /// Chapter summary.
    pub summary: Option<String>,
    /// Chapter-wide story beats in position order.
    pub beats: Option<Vec<Beat>>,
    /// Optional word and reading-time targets for this chapter.
    pub writing_goals: Option<crate::goals::ChapterGoals>,
}

/// A story beat within a chapter, independent of scene dividers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Beat {
    /// Stable identifier unique within this chapter.
    pub id: String,
    /// Short display title.
    pub title: String,
    /// Narrative intent.
    pub description: String,
    /// Chapter-wide ordering key.
    pub position: i64,
    /// Author-defined progress label.
    pub status: String,
}

fn chapter_beats(yaml: &Yaml) -> Result<Option<Vec<Beat>>> {
    let items = match frontmatter_field(yaml, "beats") {
        None | Some(Yaml::Value(Scalar::Null)) => return Ok(None),
        Some(Yaml::Sequence(items)) => items,
        _ => return Err(ThreadmarkError::Parse("beats must be a list".into())),
    };
    let mut beats = Vec::with_capacity(items.len());
    let mut ids = HashSet::new();
    for (index, item) in items.iter().enumerate() {
        let required = |field: &str| {
            optional_string(item, field)?.ok_or_else(|| {
                ThreadmarkError::Parse(format!("beats[{index}].{field} must be a string"))
            })
        };
        let id = required("id")?;
        if id.trim().is_empty() || !ids.insert(id.clone()) {
            return Err(ThreadmarkError::Parse(format!(
                "Invalid or duplicate beat ID at beats[{index}]"
            )));
        }
        beats.push(Beat {
            id,
            title: required("title")?,
            description: required("description")?,
            position: item
                .as_mapping_get("position")
                .and_then(Yaml::as_integer)
                .ok_or_else(|| {
                    ThreadmarkError::Parse(format!("beats[{index}].position must be an integer"))
                })?,
            status: required("status")?,
        });
    }
    beats.sort_by_key(|beat| beat.position);
    Ok(Some(beats))
}

/// Entity sheet metadata. Missing or null fields are represented by `None`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct EntityFrontmatter {
    /// The kind of entity, stored as `type` in YAML.
    #[serde(rename = "type")]
    pub entity_type: Option<EntityKind>,
    /// Short description of the Story Bible entry.
    pub summary: Option<String>,
    /// Alternative names.
    pub aliases: Option<Vec<String>>,
    /// Reference to the first appearance.
    pub first_appearance: Option<String>,
    /// Entity tags.
    pub tags: Option<Vec<String>>,
}

/// Parses Chapter metadata from a Markdown document.
///
/// Returns `None` when no frontmatter is present. Unknown fields are ignored;
/// invalid YAML or a documented field with an invalid type is a parse error.
/// Delimiters and YAML mapping rules are the same as for [`count_words`].
pub fn parse_chapter_frontmatter(markdown: &str) -> Result<Option<ChapterFrontmatter>> {
    let (metadata, _) = split_frontmatter(markdown)?;
    metadata
        .map(|yaml| {
            Ok(ChapterFrontmatter {
                title: optional_string(&yaml, "title")?,
                status: optional_string(&yaml, "status")?,
                pov: optional_string(&yaml, "pov")?,
                location: optional_string(&yaml, "location")?,
                characters: optional_strings(&yaml, "characters")?,
                places: optional_strings(&yaml, "places")?,
                tags: optional_strings(&yaml, "tags")?,
                summary: optional_string(&yaml, "summary")?,
                beats: chapter_beats(&yaml)?,
                writing_goals: crate::goals::chapter_goals(&yaml)?,
            })
        })
        .transpose()
}

/// Parses Entity metadata from a Markdown document.
///
/// Returns `None` when no frontmatter is present. Unknown fields are ignored;
/// invalid YAML, field types, or entity types are parse errors. Delimiters and
/// YAML mapping rules are the same as for [`count_words`].
pub fn parse_entity_frontmatter(markdown: &str) -> Result<Option<EntityFrontmatter>> {
    let (metadata, _) = split_frontmatter(markdown)?;
    metadata
        .map(|yaml| {
            let entity_type = match optional_string(&yaml, "type")?.as_deref() {
                None => None,
                Some(id) => Some(
                    EntityKind::from_id(id)
                        .ok_or_else(|| ThreadmarkError::Parse("invalid entity type".into()))?,
                ),
            };
            Ok(EntityFrontmatter {
                entity_type,
                summary: optional_string(&yaml, "summary")?,
                aliases: optional_strings(&yaml, "aliases")?,
                first_appearance: optional_string(&yaml, "first_appearance")?,
                tags: optional_strings(&yaml, "tags")?,
            })
        })
        .transpose()
}

pub(crate) fn optional_string(yaml: &Yaml, field: &str) -> Result<Option<String>> {
    match frontmatter_field(yaml, field) {
        None | Some(Yaml::Value(Scalar::Null)) => Ok(None),
        Some(Yaml::Value(Scalar::String(value))) => Ok(Some(value.clone())),
        _ => Err(ThreadmarkError::Parse(format!(
            "frontmatter field '{field}' must be a string"
        ))),
    }
}

pub(crate) fn optional_strings(yaml: &Yaml, field: &str) -> Result<Option<Vec<String>>> {
    match frontmatter_field(yaml, field) {
        None | Some(Yaml::Value(Scalar::Null)) => Ok(None),
        Some(Yaml::Sequence(values)) => values
            .iter()
            .map(|value| match value {
                Yaml::Value(Scalar::String(value)) => Ok(value.clone()),
                _ => Err(ThreadmarkError::Parse(format!(
                    "frontmatter field '{field}' must be a list of strings"
                ))),
            })
            .collect::<Result<Vec<_>>>()
            .map(Some),
        _ => Err(ThreadmarkError::Parse(format!(
            "frontmatter field '{field}' must be a list of strings"
        ))),
    }
}

pub(crate) fn frontmatter_field<'a>(yaml: &'a Yaml, field: &str) -> Option<&'a Yaml> {
    match yaml {
        Yaml::Mapping(mapping) => mapping.get(&Yaml::Value(Scalar::String(field.to_owned()))),
        _ => None,
    }
}

/// Statistics for a single Markdown document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DocumentStats {
    /// Number of words in the document body.
    pub words: usize,
    /// Number of body wikilinks, including duplicates.
    pub wikilinks: usize,
    /// Number of distinct body wikilink targets, compared exactly.
    pub unique_wikilinks: usize,
    /// Whether the document has valid YAML frontmatter.
    pub has_frontmatter: bool,
}

/// Computes statistics using the existing word-count and wikilink rules.
///
/// Invalid frontmatter is returned as a parse error.
pub fn document_stats(content: &str) -> Result<DocumentStats> {
    let words = count_words(content)?;
    let document = parse_markdown(content);
    let unique_wikilinks = document.wikilinks.iter().collect::<HashSet<_>>().len();

    Ok(DocumentStats {
        words,
        wikilinks: document.wikilinks.len(),
        unique_wikilinks,
        has_frontmatter: line_content(content.split_inclusive('\n').next().unwrap_or("")) == "---",
    })
}

/// Parsed Markdown document with metadata and body content.
///
/// Contains the original markdown, the body (content after YAML frontmatter),
/// and all wikilinks found in the body for cross-document linking.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkdownDocument {
    /// Original full markdown content, including frontmatter and body
    pub content: String,
    /// Markdown body content (after YAML frontmatter is stripped)
    pub body: String,
    /// All wikilink targets `[[target]]` found in the body, in document order
    pub wikilinks: Vec<String>,
}

/// Parses a Markdown document with optional YAML frontmatter.
///
/// Returns a [`MarkdownDocument`] containing:
/// - `content`: The original markdown unchanged
/// - `body`: The markdown after YAML frontmatter (if present)
/// - `wikilinks`: All `[[wikilink]]` targets found in the body only (not frontmatter)
///
/// Frontmatter starts with `---` and ends with either `---` or `...` on its own line.
///
/// See [`extract_wikilinks`] for target and Markdown parsing rules.
///
/// # Examples
///
/// ```
/// use threadmark_core::parser::parse_markdown;
///
/// let doc = parse_markdown("---\ntitle: Story\n---\nMeet [[Alice]] and [[Bob|character]].");
/// assert_eq!(doc.wikilinks, ["Alice", "Bob"]);
/// assert_eq!(doc.body, "Meet [[Alice]] and [[Bob|character]].");
/// ```
pub fn parse_markdown(content: &str) -> MarkdownDocument {
    let body = body_without_frontmatter(content);

    MarkdownDocument {
        content: content.to_owned(),
        body: body.to_owned(),
        wikilinks: extract_wikilinks(body),
    }
}

fn body_without_frontmatter(content: &str) -> &str {
    let Some(opening_end) = content
        .strip_prefix("---\r\n")
        .map(|rest| content.len() - rest.len())
        .or_else(|| {
            content
                .strip_prefix("---\n")
                .map(|rest| content.len() - rest.len())
        })
    else {
        return content;
    };

    let mut offset = opening_end;
    for line in content[opening_end..].split_inclusive('\n') {
        let line_content = line.strip_suffix('\n').unwrap_or(line);
        let line_content = line_content.strip_suffix('\r').unwrap_or(line_content);
        offset += line.len();
        if matches!(line_content, "---" | "...") {
            return &content[offset..];
        }
    }

    content
}

/// Extracts all wikilinks (`[[target]]` or `[[target|display]]`) from markdown body.
///
/// Returns wikilinks in document order, including duplicates. Target whitespace
/// is trimmed; display text (after `|`) and heading or block fragments (after
/// `#`) are discarded. Empty targets are skipped.
///
/// Wikilinks are parsed using pulldown-cmark's Markdown rules. Links in code
/// and escaped links are ignored; embeds (`![[target]]`) are included.
///
/// # Examples
///
/// ```
/// use threadmark_core::parser::extract_wikilinks;
///
/// let links = extract_wikilinks("See [[Chapter 1]] and [[Epilogue|end]]. Also [[");
/// assert_eq!(links, ["Chapter 1", "Epilogue"]);
/// ```
pub fn extract_wikilinks(body: &str) -> Vec<String> {
    Parser::new_ext(body, Options::ENABLE_WIKILINKS)
        .filter_map(|event| match event {
            Event::Start(
                Tag::Link {
                    link_type: LinkType::WikiLink { .. },
                    dest_url,
                    ..
                }
                | Tag::Image {
                    link_type: LinkType::WikiLink { .. },
                    dest_url,
                    ..
                },
            ) => {
                let target = dest_url.split('#').next().unwrap_or("").trim();
                (!target.is_empty()).then(|| target.to_owned())
            }
            _ => None,
        })
        .collect()
}

/// Return beat and scene comments in prose, including multiline markers but
/// excluding examples inside code. Each pair contains the kind and payload.
pub fn story_markers(body: &str) -> Vec<(&str, &str)> {
    let mut markers = Vec::new();
    let mut start = None;
    for (event, range) in Parser::new(body).into_offset_iter() {
        if !matches!(event, Event::Html(_) | Event::InlineHtml(_)) {
            start = None;
            continue;
        }
        let text = &body[range.clone()];
        if text.trim_start().starts_with("<!--") {
            start = Some(range.start);
        }
        if let Some(offset) = start {
            if let Some(comment) = body[offset..range.end].trim().strip_suffix("-->") {
                start = None;
                if let Some((kind @ ("beat" | "scene"), value)) =
                    comment.trim_start_matches("<!--").trim().split_once(':')
                {
                    markers.push((kind, value));
                }
            }
        }
    }
    markers
}

/// Where an extracted link was found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum LinkOrigin {
    /// A wikilink in the Markdown body.
    Body,
    /// A `[[wikilink]]` inside a top-level frontmatter field.
    Frontmatter {
        /// The top-level frontmatter key containing the link.
        field: String,
    },
}

/// A link target with its original text and location.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExtractedLink {
    /// Link target as written (trimmed; display text and fragments removed).
    pub target: String,
    /// Where the link was found.
    pub origin: LinkOrigin,
    /// 1-based line in the original document for body links.
    pub line: Option<usize>,
}

/// Extracts frontmatter links (in key order) followed by body links.
///
/// Body links follow [`extract_wikilinks`]. Frontmatter links are `[[target]]`
/// occurrences in string values, found recursively under each top-level key;
/// the `entities` correction block is not treated as links. Invalid frontmatter
/// is a parse error.
pub fn extract_links(content: &str) -> Result<Vec<ExtractedLink>> {
    let (metadata, _) = split_frontmatter(content)?;
    let mut links = Vec::new();
    if let Some(Yaml::Mapping(mapping)) = &metadata {
        for (key, value) in mapping {
            if let Yaml::Value(Scalar::String(field)) = key {
                if field != "entities" {
                    collect_frontmatter_links(value, field, &mut links);
                }
            }
        }
    }

    let body = body_without_frontmatter(content);
    let first_line = 1 + content[..content.len() - body.len()].matches('\n').count();
    let mut line = first_line;
    let mut consumed = 0;
    for (event, range) in Parser::new_ext(body, Options::ENABLE_WIKILINKS).into_offset_iter() {
        if let Event::Start(
            Tag::Link {
                link_type: LinkType::WikiLink { .. },
                dest_url,
                ..
            }
            | Tag::Image {
                link_type: LinkType::WikiLink { .. },
                dest_url,
                ..
            },
        ) = event
        {
            let target = dest_url.split('#').next().unwrap_or("").trim();
            if !target.is_empty() {
                line += body[consumed..range.start].matches('\n').count();
                consumed = range.start;
                links.push(ExtractedLink {
                    target: target.to_owned(),
                    origin: LinkOrigin::Body,
                    line: Some(line),
                });
            }
        }
    }
    Ok(links)
}

fn collect_frontmatter_links(value: &Yaml, field: &str, links: &mut Vec<ExtractedLink>) {
    match value {
        Yaml::Value(Scalar::String(text)) => {
            for target in bracketed_targets(text) {
                links.push(ExtractedLink {
                    target,
                    origin: LinkOrigin::Frontmatter {
                        field: field.to_owned(),
                    },
                    line: None,
                });
            }
        }
        Yaml::Sequence(values) => values
            .iter()
            .for_each(|value| collect_frontmatter_links(value, field, links)),
        Yaml::Mapping(mapping) => mapping
            .values()
            .for_each(|value| collect_frontmatter_links(value, field, links)),
        _ => {}
    }
}

fn bracketed_targets(text: &str) -> Vec<String> {
    let mut targets = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("[[") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("]]") else { break };
        if let Some(target) = link_target(&after[..end]) {
            targets.push(target);
        }
        rest = &after[end + 2..];
    }
    targets
}

/// Reduces wikilink inner text (`target#heading|display`) to its target.
fn link_target(inner: &str) -> Option<String> {
    let target = inner.split('|').next().unwrap_or("");
    let target = target.split('#').next().unwrap_or("").trim();
    (!target.is_empty()).then(|| target.to_owned())
}

/// Extracts a name written as `[[Name]]` or plain `Name`.
pub(crate) fn name_from_reference(text: &str) -> Option<String> {
    let trimmed = text.trim();
    match trimmed
        .strip_prefix("[[")
        .and_then(|t| t.strip_suffix("]]"))
    {
        Some(inner) => link_target(inner),
        None => (!trimmed.is_empty()).then(|| trimmed.to_owned()),
    }
}

#[cfg(test)]
mod link_extraction_tests {
    use super::{extract_links, LinkOrigin};

    #[test]
    fn extracts_frontmatter_and_body_links_with_lines() {
        let doc = "---\ntitle: T\npov: \"[[Elena Rostova|Elena]]\"\ncharacters:\n  - \"[[A]]\"\n  - \"[[B#x]] and [[C]]\"\nentities:\n  - name: \"[[Skipped]]\"\n---\nLine one\n\nSee [[Harbor]].\n";
        let links = extract_links(doc).unwrap();
        let summary: Vec<_> = links
            .iter()
            .map(|l| (l.target.as_str(), l.origin.clone(), l.line))
            .collect();
        let fm = |f: &str| LinkOrigin::Frontmatter { field: f.into() };
        assert_eq!(
            summary,
            [
                ("Elena Rostova", fm("pov"), None),
                ("A", fm("characters"), None),
                ("B", fm("characters"), None),
                ("C", fm("characters"), None),
                ("Harbor", LinkOrigin::Body, Some(12)),
            ]
        );
    }
}

#[cfg(test)]
mod tests {
    use super::{count_words, document_stats, extract_wikilinks, parse_markdown};

    #[test]
    fn document_stats_count_exact_distinct_targets() {
        let stats = document_stats("[[Elena]] [[Harbor]] [[Elena]]").unwrap();
        assert_eq!(stats.wikilinks, 3);
        assert_eq!(stats.unique_wikilinks, 2);
        assert!(!stats.has_frontmatter);
    }

    #[test]
    fn empty_frontmatter_and_inline_html() {
        assert_eq!(count_words("---\n \n---\npre<em>fix</em>").unwrap(), 1);
        assert_eq!(count_words("---\n---").unwrap(), 0);
    }

    #[test]
    fn excludes_structured_annotations_from_word_counts() -> crate::error::Result<()> {
        let chapter = "Before

<!-- beat:
label: Discovery
details: |
  Ask [[Ada]]
  about the train
-->

<!-- note:
label: Revise
status: open
-->

After";
        assert_eq!(count_words(chapter)?, 2);
        Ok(())
    }

    #[test]
    fn ignores_html_blocks_and_separates_blocks() {
        assert_eq!(
            count_words("before\n\n<div>hidden words</div>\n\nafter").unwrap(),
            2
        );
        assert_eq!(count_words("- one\n- two").unwrap(), 2);
    }

    #[test]
    fn extracts_body_wikilinks_in_document_order() {
        let document = parse_markdown(
            "---\ntitle: [[Frontmatter title]]\n---\n\
             First [[Zelda]] then [[Link|display text]] and [[Ganondorf]].",
        );

        assert_eq!(document.wikilinks, ["Zelda", "Link", "Ganondorf"]);
    }

    #[test]
    fn recovers_from_unmatched_and_nested_openers() {
        let body = "An unfinished [[draft ... then [[Bob]] and [[Alice]]. \
                    [[[[]] [[old [[middle [[New|label]] [[unclosed";
        assert_eq!(extract_wikilinks(body), ["Bob", "Alice", "New"]);
    }

    #[test]
    fn extracts_targets_and_excludes_code_and_escaped_links() {
        let body = "[[ Bob#Heading|label ]] [[ Bob#^block ]] [[Bob]] [[ |empty]] \
                    [[#section]] ![[Embed]] `[[Code]]` \\[[Escaped]] [[End#]]\n\
                    ```\n[[Fence]]\n```\n\n    [[Indented]]";
        assert_eq!(
            extract_wikilinks(body),
            ["Bob", "Bob", "Bob", "Embed", "End"]
        );
    }

    #[test]
    fn parses_wikilinks_in_body_without_changing_content() {
        let body = "Before [[Elena]] and `[[hidden]]`.\n\n\
                    ```md\n[[hidden too]]\n```\n\n\
                    \\[[escaped]] ![[Harbor#Pier|view]] [[Elena|again]].\n";
        let content = format!("---\npov: \"[[metadata]]\"\n...\n{body}");
        let document = parse_markdown(&content);

        assert_eq!(document.content, content);
        assert_eq!(document.body, body);
        assert_eq!(document.wikilinks, ["Elena", "Harbor", "Elena"]);
    }

    #[test]
    fn excludes_links_present_only_in_frontmatter() {
        let document = parse_markdown(
            "---\npov: [[Elena]]\ncharacters:\n  - [[Rostova]]\n---\nNo links here.",
        );

        assert!(document.wikilinks.is_empty());
    }

    #[test]
    fn recognizes_both_frontmatter_closing_delimiters() {
        for newline in ["\n", "\r\n"] {
            for closing in ["---", "..."] {
                let body = format!("[[Bob]]{newline}---{newline}[[Alice|display]]{newline}");
                let content =
                    format!("---{newline}pov: \"[[Elena]]\"{newline}{closing}{newline}{body}");
                let document = parse_markdown(&content);

                assert_eq!(document.content, content);
                assert_eq!(document.body, body);
                assert_eq!(document.wikilinks, ["Bob", "Alice"]);

                let content = format!("---{newline}pov: \"[[Elena]]\"{newline}{closing}");
                let document = parse_markdown(&content);
                assert_eq!(document.content, content);
                assert!(document.body.is_empty());
                assert!(document.wikilinks.is_empty());
            }
        }
    }

    #[test]
    fn preserves_original_markdown_and_body_unchanged() {
        let content = "---\r\ntitle: Example\r\n---\r\n# Heading\r\n\r\nBody [[Link]].  \r\n";
        let document = parse_markdown(content);

        assert_eq!(document.content, content);
        assert_eq!(document.body, "# Heading\r\n\r\nBody [[Link]].  \r\n");
    }
}

#[cfg(test)]
mod numeric_tests {
    use super::*;

    #[test]
    fn oversized_integer_keys_compare_exactly_across_bases() {
        let decimal = parse_integer("18446744073709551616").unwrap();
        assert!(decimal.is_some());
        assert_eq!(parse_integer("0x10000000000000000").unwrap(), decimal);
        assert_eq!(parse_integer("0o2000000000000000000000").unwrap(), decimal);
        assert_ne!(parse_integer("18446744073709551617").unwrap(), decimal);
        assert_ne!(parse_integer("-18446744073709551616").unwrap(), decimal);
    }

    #[test]
    fn float_keys_normalize_special_values_and_exponents() {
        assert_eq!(normalize_float("-0.00"), Some("float:0".into()));
        assert_eq!(normalize_float(".NaN"), Some("float:.nan".into()));
        assert_eq!(normalize_float("-.Inf"), Some("float:-.inf".into()));
        assert_eq!(normalize_float("1.20e2"), normalize_float("120.0"));
        assert_eq!(normalize_float("invalid"), None);
    }
}
