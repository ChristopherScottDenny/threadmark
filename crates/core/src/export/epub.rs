//! Reflowable EPUB 3 export using the in-process ZIP backend.
use super::{Chapter, Content, Manuscript};
use crate::error::{Result, ThreadmarkError};
use pulldown_cmark::{html, Event, Tag, TagEnd};
use quick_xml::escape::escape;
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

fn error(e: impl std::fmt::Display) -> ThreadmarkError {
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
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    // EPUB requires the first member to be uncompressed, with no extra fields.
    zip.start_file(
        "mimetype",
        SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
    )
    .map_err(error)?;
    zip.write_all(b"application/epub+zip")?;
    let mut add = |name: &str, text: &str| -> Result<()> {
        zip.start_file(
            name,
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated),
        )
        .map_err(error)?;
        zip.write_all(text.as_bytes())?;
        Ok(())
    };
    add(
        "META-INF/container.xml",
        r#"<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#,
    )?;
    add(
        "OEBPS/stylesheet.css",
        "h1 { margin: 2em 0; } hr { width: 25%; margin: 2em auto; }",
    )?;
    let mut nav = format!(
        r#"<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="{lang}" lang="{lang}">
<head><title>Contents</title></head><body><nav epub:type="toc"><h1>Contents</h1><ol>"#
    );
    let mut manifest = String::new();
    let mut spine = String::new();
    for (index, chapter) in book.chapters.iter().enumerate() {
        let id = format!("chapter-{}", index + 1);
        add(&format!("OEBPS/{id}.xhtml"), &xhtml(chapter, lang)?)?;
        manifest.push_str(&format!(
            r#"<item id="{id}" href="{id}.xhtml" media-type="application/xhtml+xml"/>"#
        ));
        spine.push_str(&format!(r#"<itemref idref="{id}"/>"#));
        nav.push_str(&format!(
            r#"<li><a href="{id}.xhtml">{}</a></li>"#,
            escape(&chapter.title)
        ));
    }
    nav.push_str("</ol></nav></body></html>");
    add("OEBPS/nav.xhtml", &nav)?;
    let author = book
        .author
        .as_ref()
        .map(|a| format!("<dc:creator>{}</dc:creator>", escape(a)))
        .unwrap_or_default();
    let modified = time::OffsetDateTime::now_utc()
        .format(time::macros::format_description!(
            "[year]-[month]-[day]T[hour]:[minute]:[second]Z"
        ))
        .map_err(error)?;
    let identifier = uuid::Uuid::new_v4();
    let title = escape(&book.title);
    add(
        "OEBPS/content.opf",
        &format!(
            r#"<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book">urn:uuid:{identifier}</dc:identifier>
<dc:title>{title}</dc:title>{author}<dc:language>{lang}</dc:language>
<meta property="dcterms:modified">{modified}</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="stylesheet.css" media-type="text/css"/>{manifest}</manifest>
<spine>{spine}</spine></package>"#
        ),
    )?;
    Ok(zip.finish().map_err(error)?.into_inner())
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
        let package = read("OEBPS/content.opf")?;
        assert!(package.contains(">fr<"));
        assert!(package.contains("<dc:title>A &amp; B</dc:title>"));
        assert!(package.contains(
            r#"<spine><itemref idref="chapter-1"/><itemref idref="chapter-2"/></spine>"#
        ));
        Ok(())
    }
}
