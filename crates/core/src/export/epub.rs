//! Reflowable EPUB 3 export using the in-process ZIP backend.
use super::{Chapter, Content, Manuscript};
use crate::error::{Result, ThreadmarkError};
use epub_builder::{EpubBuilder, EpubContent, EpubVersion, ZipLibrary};
use pulldown_cmark::{html, Event, Tag, TagEnd};
use quick_xml::escape::escape;

fn error(e: epub_builder::Error) -> ThreadmarkError {
    ThreadmarkError::Export(format!("EPUB generation failed: {e}"))
}

/// Package the chapters in manuscript order without reading external resources.
pub fn render(book: &Manuscript) -> Result<Vec<u8>> {
    if book.chapters.is_empty() {
        return Err(ThreadmarkError::Export("No chapters to export".into()));
    }
    let lang = book.language.as_deref().unwrap_or("und");
    if lang
        .split('-')
        .any(|part| part.is_empty() || !part.bytes().all(|b| b.is_ascii_alphanumeric()))
    {
        return Err(ThreadmarkError::Export("Invalid book language tag".into()));
    }
    let mut builder = EpubBuilder::new(ZipLibrary::new().map_err(error)?).map_err(error)?;
    builder.epub_version(EpubVersion::V33);
    builder.metadata("title", &book.title).map_err(error)?;
    builder.metadata("lang", lang).map_err(error)?;
    if let Some(author) = &book.author {
        builder.metadata("author", author).map_err(error)?;
    }
    builder
        .stylesheet("h1 { margin-block: 2em; } hr { width: 25%; margin: 2em auto; }".as_bytes())
        .map_err(error)?;
    for (index, chapter) in book.chapters.iter().enumerate() {
        let page = xhtml(chapter, lang)?;
        builder
            .add_content(
                EpubContent::new(format!("chapter-{}.xhtml", index + 1), page.as_bytes())
                    .title(&chapter.title),
            )
            .map_err(error)?;
    }
    let mut bytes = Vec::new();
    builder.generate(&mut bytes).map_err(error)?;
    Ok(bytes)
}

fn xhtml(chapter: &Chapter, lang: &str) -> Result<String> {
    let title = escape(&chapter.title);
    let mut page = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="{lang}" lang="{lang}">
<head><title>{title}</title><link rel="stylesheet" type="text/css" href="stylesheet.css" /></head>
<body><h1>{title}</h1>"#
    );
    let mut events = Vec::new();
    for item in &chapter.body {
        match item {
            Content::SceneBreak => events.push(Event::Rule),
            // Keep link labels without embedding vault paths or executable URLs.
            Content::Markdown(
                Event::Start(Tag::Link { .. })
                | Event::End(TagEnd::Link)
                | Event::Html(_)
                | Event::InlineHtml(_),
            ) => {}
            Content::Markdown(Event::Start(Tag::Image { .. })) => {
                return Err(ThreadmarkError::Export(
                    "EPUB does not yet support embedded images".into(),
                ))
            }
            Content::Markdown(event) => events.push(event.clone()),
        }
    }
    html::push_html(&mut page, events.into_iter());
    page.push_str("</body></html>");
    if ["%%", "{++", "{--", "{~~", "{&gt;&gt;", "{=="]
        .iter()
        .any(|s| page.contains(s))
    {
        return Err(ThreadmarkError::Export(
            "Resolve review markup before EPUB export".into(),
        ));
    }
    Ok(page)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::export::{compile, Source};
    use std::io::{Cursor, Read};

    #[test]
    fn offline_package() -> std::result::Result<(), Box<dyn std::error::Error>> {
        let mut book = compile("A & B", None, &[
            Source {path:"Chapters/b.md", markdown:"---\nposition: 2\n---\nSecond"},
            Source {path:"Chapters/a.md", markdown:"---\ntitle: 'A & B'\nposition: 1\n---\n*Éva* [[Alice]]\n\n---\n\n<!-- note: private -->\n\n[End](file:///private)"}
        ],None)?;
        book.language = Some("fr".into());
        let mut zip = zip::ZipArchive::new(Cursor::new(render(&book)?))?;
        assert_eq!(zip.by_index(0)?.name()?, "mimetype");
        let mut read = |name: &str| -> std::io::Result<String> {
            let mut s = String::new();
            zip.by_name(name)?.read_to_string(&mut s)?;
            Ok(s)
        };
        assert_eq!(read("mimetype")?, "application/epub+zip");
        let page = read("OEBPS/chapter-1.xhtml")?;
        assert!(
            page.contains("<em>Éva</em> Alice")
                && page.contains("<hr />")
                && !page.contains("private"),
            "{page}"
        );
        assert!(read("OEBPS/chapter-2.xhtml")?.contains("Second"));
        assert!(read("OEBPS/nav.xhtml")?.contains("A &amp; B"));
        assert!(read("OEBPS/content.opf")?.contains(">fr<"));
        Ok(())
    }
}
