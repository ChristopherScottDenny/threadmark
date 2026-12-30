//! Compile live vault snapshots into an ordered manuscript without touching disk.
pub mod docx;
#[cfg(feature = "epub")]
pub mod epub;
#[cfg(feature = "pdf")]
pub mod pdf;

use crate::{
    error::{Result, ThreadmarkError},
    goals::book::Book,
    parser::navigation_document,
};
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};
use std::collections::HashSet;

/// Vault-relative path and current editor text.
pub struct Source<'a> {
    /// Slash-separated vault path.
    pub path: &'a str,
    /// Full Markdown including any opening frontmatter.
    pub markdown: &'a str,
}

/// Only public book properties are copied into the manuscript.
#[derive(Debug)]
pub struct Manuscript {
    /// Book title, vault name or "Untitled".
    pub title: String,
    /// Optional subtitle.
    pub subtitle: Option<String>,
    /// Optional author credit.
    pub author: Option<String>,
    /// Language tag for the renderer.
    pub language: Option<String>,
    /// Chapters in reading order.
    pub chapters: Vec<Chapter>,
}

/// A renderer emits the title once before consuming the body.
#[derive(Debug)]
pub struct Chapter {
    /// Frontmatter title or file stem.
    pub title: String,
    /// Balanced Markdown events with explicit scene boundaries.
    pub body: Vec<Content>,
}

/// Format-independent rendering instructions.
#[derive(Debug, PartialEq)]
pub enum Content {
    /// A top-level thematic break.
    SceneBreak,
    /// Nested rules, inline formatting and block structure retain CommonMark semantics.
    Markdown(Event<'static>),
}

fn clean(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|s| !s.is_empty())
}

/// Pass files in Explorer order so equal and absent positions retain the
/// client's locale-aware numeric path ordering. Selection is by path only.
/// Use None for all chapters. An explicit selection must resolve completely.
pub fn compile(
    vault_name: &str,
    book: Option<&Book>,
    files: &[Source<'_>],
    selection: Option<&[&str]>,
) -> Result<Manuscript> {
    let mut pending = selection.map(|paths| paths.iter().copied().collect::<HashSet<_>>());
    let mut seen = HashSet::new();
    let mut chapters = Vec::new();
    for file in files {
        let Some(name) = file.path.strip_prefix("Chapters/") else {
            continue;
        };
        let Some((stem, ext)) = name.rsplit_once('.') else {
            continue;
        };
        if stem.trim().is_empty() || stem.contains(['/', '\\']) || !ext.eq_ignore_ascii_case("md") {
            continue;
        }
        if !seen.insert(file.path) {
            return Err(ThreadmarkError::Parse(format!(
                "Duplicate chapter: {}",
                file.path
            )));
        }
        if pending
            .as_mut()
            .is_some_and(|paths| !paths.remove(file.path))
        {
            continue;
        }
        let (nav, body, _) = navigation_document(file.markdown)?;
        let title = nav.title.unwrap_or_else(|| stem.to_owned());
        let body = compile_body(body, &title);
        chapters.push((nav.position, Chapter { title, body }));
    }
    if let Some(path) = pending.and_then(|paths| paths.into_iter().min()) {
        return Err(ThreadmarkError::Parse(format!("Unknown chapter: {path}")));
    }
    if chapters.is_empty() {
        return Err(ThreadmarkError::Parse("Select at least one chapter".into()));
    }
    chapters.sort_by_key(|(position, _)| (position.is_none(), *position));
    Ok(Manuscript {
        title: clean(book.and_then(|b| b.title.as_deref()))
            .or_else(|| clean(Some(vault_name)))
            .unwrap_or("Untitled")
            .to_owned(),
        subtitle: clean(book.and_then(|b| b.subtitle.as_deref())).map(str::to_owned),
        author: clean(book.and_then(|b| b.author.as_deref())).map(str::to_owned),
        language: clean(book.and_then(|b| b.language.as_deref())).map(str::to_owned),
        chapters: chapters.into_iter().map(|(_, chapter)| chapter).collect(),
    })
}

fn compile_body(body: &str, title: &str) -> Vec<Content> {
    use Content::Markdown;
    let mut output = Vec::new();
    let mut stack = Vec::new();
    for event in Parser::new_ext(body, Options::ENABLE_WIKILINKS) {
        match &event {
            // Code examples arrive as Code or Text, never as raw HTML.
            Event::Html(_) | Event::InlineHtml(_) => continue,
            Event::Start(tag) => {
                let omit = matches!(
                    tag,
                    Tag::HtmlBlock
                        | Tag::Link {
                            link_type: LinkType::WikiLink { .. },
                            ..
                        }
                        | Tag::Image {
                            link_type: LinkType::WikiLink { .. },
                            ..
                        }
                );
                stack.push(omit);
                if omit {
                    continue;
                }
            }
            Event::End(_) if stack.pop() == Some(true) => continue,
            Event::Rule if stack.is_empty() => {
                output.push(Content::SceneBreak);
                continue;
            }
            _ => {}
        }
        output.push(Markdown(event.into_static()));
    }
    if matches!(
        output.first(),
        Some(Markdown(Event::Start(Tag::Heading { .. })))
    ) {
        let mut heading = String::new();
        for (index, item) in output.iter().enumerate() {
            match item {
                Markdown(Event::Text(text) | Event::Code(text)) => heading.push_str(text),
                Markdown(Event::End(TagEnd::Heading(_))) => {
                    if heading.trim() == title {
                        output.drain(..=index);
                    }
                    break;
                }
                _ => {}
            }
        }
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use Content::Markdown;

    #[test]
    fn selection_preserves_explorer_ties_and_skips_other_files() -> Result<()> {
        let files = [
            Source {
                path: "Chapters/Later.md",
                markdown: "draft",
            },
            Source {
                path: "Chapters/2.md",
                markdown: "---\nposition: 1\n---\nTwo",
            },
            Source {
                path: "Chapters/10.md",
                markdown: "---\nposition: 1\n---\nTen",
            },
            Source {
                path: "Chapters/Z.md",
                markdown: "---\nposition: 0\ntitle: Opening\n---\nStart",
            },
            Source {
                path: "Characters/A.md",
                markdown: "private",
            },
            Source {
                path: "Chapters/../Places/A.md",
                markdown: "private",
            },
        ];
        let titles = |m: Manuscript| m.chapters.into_iter().map(|c| c.title).collect::<Vec<_>>();
        let all = compile("Novel", None, &files, None)?;
        assert_eq!(all.title, "Novel");
        assert_eq!(titles(all), ["Opening", "2", "10", "Later"]);
        let selected = compile("", None, &files, Some(&["Chapters/10.md", "Chapters/2.md"]))?;
        assert_eq!(selected.title, "Untitled");
        assert_eq!(titles(selected), ["2", "10"]);
        for paths in [&[][..], &["Characters/A.md"], &["Chapters/2.md", "missing"]] {
            assert!(matches!(
                compile("", None, &files, Some(paths)),
                Err(ThreadmarkError::Parse(_))
            ));
        }
        Ok(())
    }

    #[test]
    fn excludes_annotations_and_redundant_title_but_keeps_code() -> Result<()> {
        let source = Source {
            path: "Chapters/a.md",
            markdown: r#"---
title: Arrival
summary: secret
---
<!-- scene: secret -->
# *Arrival*

[[Ada]] met [[id|Éva]]. <!-- note: secret -->

<!-- beat-end: secret -->

<!-- beat:
secret
-->

<!-- note:
secret
-->

`<!-- note: example -->`

~~~
<!-- beat: example -->
***
~~~

> ***

***

## After"#,
        };
        let manuscript = compile("", None, &[source], None)?;
        let body = &manuscript.chapters[0].body;
        let text = body
            .iter()
            .filter_map(|item| match item {
                Markdown(Event::Text(t) | Event::Code(t)) => Some(t.as_ref()),
                _ => None,
            })
            .collect::<String>();
        assert!(text.contains("Ada met Éva."), "{text}");
        assert!(text.contains("<!-- note: example -->"));
        assert!(text.contains("<!-- beat: example -->"));
        assert!(!format!("{body:?}").contains("secret"));
        assert!(!text.contains("Arrival"));
        assert!(text.contains("After"));
        assert_eq!(
            body.iter()
                .filter(|item| **item == Content::SceneBreak)
                .count(),
            1
        );
        assert!(body.contains(&Markdown(Event::Rule)));
        Ok(())
    }

    #[test]
    fn preserves_rich_text() {
        let body = compile_body(
            "> 1. *Hello* **world** [link](https://example.org)",
            "Title",
        );
        for tag in [
            Tag::BlockQuote(None),
            Tag::List(Some(1)),
            Tag::Item,
            Tag::Emphasis,
            Tag::Strong,
        ] {
            assert!(body.contains(&Markdown(Event::Start(tag))));
        }
        assert!(body.iter().any(|item| matches!(item,Markdown(Event::Start(Tag::Link{dest_url,..})) if dest_url.as_ref()=="https://example.org")));
    }
}
