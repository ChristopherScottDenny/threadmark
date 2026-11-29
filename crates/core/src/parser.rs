use pulldown_cmark::{Event, Parser, TagEnd};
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
    let mut lines = markdown.split_inclusive('\n');
    let first = lines.next().unwrap_or("");
    if line_content(first) != "---" {
        return Ok(markdown);
    }

    let start = first.len();
    let mut offset = start;
    for line in lines {
        if matches!(line_content(line), "---" | "...") {
            let yaml = &markdown[start..offset];
            if !yaml.trim().is_empty() {
                let documents = YamlLoader::load_from_str(yaml)
                    .map_err(|_| ThreadmarkError::Parse("frontmatter must be valid YAML".into()))?;
                if documents.len() != 1 || !matches!(documents.first(), Some(Yaml::Hash(_))) {
                    return Err(ThreadmarkError::Parse(
                        "frontmatter must contain exactly one YAML mapping".into(),
                    ));
                }
            }
            return Ok(&markdown[offset + line.len()..]);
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
/// Wikilinks can include display text with pipes: `[[target|display]]` extracts `target`.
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
        if line_content == "---" {
            return &content[offset..];
        }
    }

    content
}

/// Extracts all wikilinks (`[[target]]` or `[[target|display]]`) from markdown body.
///
/// Returns wikilinks in document order. Display text (after `|`) is ignored;
/// only the link target is extracted. Empty targets are skipped.
/// Unclosed brackets `[[` with no matching `]]` are ignored.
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
    let mut wikilinks = Vec::new();
    let mut remaining = body;

    while let Some(opening) = remaining.find("[[") {
        let after_opening = &remaining[opening + 2..];
        let Some(closing) = after_opening.find("]]") else {
            break;
        };

        let target = after_opening[..closing]
            .split_once('|')
            .map_or(&after_opening[..closing], |(target, _)| target)
            .trim();
        if !target.is_empty() {
            wikilinks.push(target.to_owned());
        }

        remaining = &after_opening[closing + 2..];
    }

    wikilinks
}

#[cfg(test)]
mod tests {
    use super::{count_words, parse_markdown};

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
    fn excludes_links_present_only_in_frontmatter() {
        let document = parse_markdown(
            "---\npov: [[Elena]]\ncharacters:\n  - [[Rostova]]\n---\nNo links here.",
        );

        assert!(document.wikilinks.is_empty());
    }

    #[test]
    fn preserves_original_markdown_and_body_unchanged() {
        let content = "---\r\ntitle: Example\r\n---\r\n# Heading\r\n\r\nBody [[Link]].  \r\n";
        let document = parse_markdown(content);

        assert_eq!(document.content, content);
        assert_eq!(document.body, "# Heading\r\n\r\nBody [[Link]].  \r\n");
    }
}
