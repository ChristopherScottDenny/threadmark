use pulldown_cmark::{Event, Parser, TagEnd};
use yaml_rust2::{Yaml, YamlLoader};

use crate::error::{Result, ThreadmarkError};

/// Counts words in a Markdown body, excluding optional YAML frontmatter.
///
/// Frontmatter is recognized only if the first line is exactly `---`. A closing
/// line must be exactly `---` or `...`; lines may use LF or CRLF and the
/// closing delimiter may end at EOF. The content must be whitespace-only or
/// exactly one YAML mapping. Invalid, non-mapping, multi-document, or
/// unterminated frontmatter returns [`ThreadmarkError::Parse`].
///
/// A word is a maximal run of Unicode [`char::is_alphanumeric`] characters.
/// Other characters and Markdown block boundaries separate words, but inline
/// formatting preserves adjacency. Link labels, image alt text, inline code,
/// and code block contents count; link destinations and titles do not.
/// Parsing uses pulldown-cmark's default CommonMark options, with no special
/// wikilink handling.
///
/// Raw HTML is not interpreted: HTML events, including entire HTML blocks, are
/// ignored. Markdown text between inline HTML tags counts, and ignored inline
/// tags do not break adjacency.
///
/// ```
/// use threadmark_core::parser::count_words;
///
/// let chapter = "---\ntitle: Secret title\n---\ninter**nation**al [story](url)!";
/// assert_eq!(count_words(chapter).unwrap(), 2);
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
