use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use yaml_rust2::{Yaml, YamlLoader};

use crate::error::{Result, ThreadmarkError};

/// Counts words in a Markdown document, excluding optional YAML frontmatter.
///
/// Frontmatter is recognized only when the first line is exactly `---`, with
/// LF or CRLF line endings. Its closing line must be exactly `---` or `...`
/// (and may end at EOF). The YAML must contain exactly one mapping document;
/// whitespace-only frontmatter is also accepted. Missing delimiters, invalid,
/// non-mapping or multi-document YAML return [`ThreadmarkError::Parse`].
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
    let body = without_frontmatter(markdown)?;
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

    Ok(count)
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

fn split_frontmatter(markdown: &str) -> Result<(Option<Yaml>, &str)> {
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
                Yaml::Hash(Default::default())
            } else {
                let documents = YamlLoader::load_from_str(yaml)
                    .map_err(|_| ThreadmarkError::Parse("frontmatter must be valid YAML".into()))?;
                match documents.as_slice() {
                    [Yaml::Hash(_)] => documents.into_iter().next().ok_or_else(|| {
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
}

/// Supported Story Bible entity types.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EntityType {
    /// A character.
    Character,
    /// A place.
    Place,
    /// A faction.
    Faction,
    /// An item.
    Item,
}

/// Entity sheet metadata. Missing or null fields are represented by `None`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct EntityFrontmatter {
    /// The kind of entity, stored as `type` in YAML.
    #[serde(rename = "type")]
    pub entity_type: Option<EntityType>,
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
                pov: optional_string(&yaml, "pov")?,
                location: optional_string(&yaml, "location")?,
                characters: optional_strings(&yaml, "characters")?,
                places: optional_strings(&yaml, "places")?,
                tags: optional_strings(&yaml, "tags")?,
                summary: optional_string(&yaml, "summary")?,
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
                Some("character") => Some(EntityType::Character),
                Some("place") => Some(EntityType::Place),
                Some("faction") => Some(EntityType::Faction),
                Some("item") => Some(EntityType::Item),
                Some(_) => return Err(ThreadmarkError::Parse("invalid entity type".into())),
            };
            Ok(EntityFrontmatter {
                entity_type,
                aliases: optional_strings(&yaml, "aliases")?,
                first_appearance: optional_string(&yaml, "first_appearance")?,
                tags: optional_strings(&yaml, "tags")?,
            })
        })
        .transpose()
}

fn optional_string(yaml: &Yaml, field: &str) -> Result<Option<String>> {
    match frontmatter_field(yaml, field) {
        None | Some(Yaml::Null) => Ok(None),
        Some(Yaml::String(value)) => Ok(Some(value.clone())),
        _ => Err(ThreadmarkError::Parse(format!(
            "frontmatter field '{field}' must be a string"
        ))),
    }
}

fn optional_strings(yaml: &Yaml, field: &str) -> Result<Option<Vec<String>>> {
    match frontmatter_field(yaml, field) {
        None | Some(Yaml::Null) => Ok(None),
        Some(Yaml::Array(values)) => values
            .iter()
            .map(|value| match value {
                Yaml::String(value) => Ok(value.clone()),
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

fn frontmatter_field<'a>(yaml: &'a Yaml, field: &str) -> Option<&'a Yaml> {
    match yaml {
        Yaml::Hash(mapping) => mapping.get(&Yaml::String(field.to_owned())),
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
