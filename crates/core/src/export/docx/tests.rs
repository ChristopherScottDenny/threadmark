use super::*;
use crate::export::{compile, Source};
use std::{
    collections::HashMap,
    io::{Cursor, Read},
};

#[test]
fn editable_package() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let files = [
        Source {
            path: "Chapters/1.md",
            markdown: r#"---
title: 'First & <one>'
summary: private
---
# First & \<one\>

<!-- note: private -->

## Arrival

Éva — **bold** and *italic*  \
[site](https://example.org/?a=1&b=2) [local](file:///private)

> A quote.

3. Third
4. Fourth
   - Child

***

`a < b & c`"#,
        },
        Source {
            path: "Chapters/Second.md",
            markdown: "Last paragraph.",
        },
    ];
    let bytes = render(&compile("private", None, &files, None)?)?;
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes))?;
    let mut parts = HashMap::new();
    assert_eq!(zip.len(), 6);
    for i in 0..zip.len() {
        let mut part = zip.by_index(i)?;
        let mut xml = String::new();
        part.read_to_string(&mut xml)?;
        assert!(!xml.contains("private"));
        let mut reader = quick_xml::Reader::from_str(&xml);
        while reader.read_event()? != quick_xml::events::Event::Eof {}
        parts.insert(part.name()?.into_owned(), xml);
    }
    assert!(parts["[Content_Types].xml"].contains("/word/document.xml"));
    assert!(parts["_rels/.rels"].contains("word/document.xml"));
    let rels = &parts["word/_rels/document.xml.rels"];
    for target in [
        "styles.xml",
        "numbering.xml",
        "https://example.org/?a=1&amp;b=2",
    ] {
        assert!(rels.contains(target));
    }
    assert_eq!(rels.matches("TargetMode=\"External\"").count(), 1);
    let doc = &parts["word/document.xml"];
    for fragment in [
        "First &amp; &lt;one&gt;",
        "Éva — ",
        "<w:b/>",
        "<w:i/>",
        "<w:br/>",
        "<w:hyperlink r:id=\"link0\"",
        "xml:space=\"preserve\"",
        "a &lt; b &amp; c",
        "* * *",
        "Last paragraph.",
    ] {
        assert!(doc.contains(fragment), "{fragment}: {doc}");
    }
    for style in ["Heading1", "Heading2", "Quote", "SceneBreak", "Normal"] {
        assert!(doc.contains(&format!("w:pStyle w:val=\"{style}\"")));
        assert!(parts["word/styles.xml"].contains(&format!("w:styleId=\"{style}\"")));
    }
    assert_eq!(doc.matches("<w:numPr>").count(), 3);
    assert!(parts["word/numbering.xml"].contains("w:startOverride w:val=\"3\""));
    let numbering = &parts["word/numbering.xml"];
    assert!(numbering.contains(r#"<w:numFmt w:val="decimal"/>"#));
    assert!(numbering.contains(r#"<w:numFmt w:val="bullet"/>"#));
    assert_eq!(doc.matches(r#"<w:numId w:val="1"/>"#).count(), 2);
    assert_eq!(doc.matches(r#"<w:numId w:val="2"/>"#).count(), 1);
    assert_eq!(doc.matches("First &amp;").count(), 1);
    let pages: Vec<_> = doc.split("<w:pageBreakBefore/>").collect();
    assert_eq!(pages.len(), 2);
    assert!(pages[0].contains("First &amp;"));
    assert!(pages[1].contains("Second"));
    Ok(())
}

#[test]
fn rejects_invalid_xml_and_incomplete_manuscripts() -> Result<()> {
    let mut book = compile(
        "",
        None,
        &[Source {
            path: "Chapters/x.md",
            markdown: "ok",
        }],
        None,
    )?;
    book.chapters[0].title.push('\u{1}');
    assert!(matches!(render(&book), Err(ThreadmarkError::Export(_))));
    book.chapters[0].title.clear();
    book.chapters[0]
        .body
        .push(Content::Markdown(Event::Start(Tag::Strong)));
    assert!(matches!(render(&book), Err(ThreadmarkError::Export(_))));
    book.chapters.clear();
    assert!(matches!(render(&book), Err(ThreadmarkError::Export(_))));
    Ok(())
}
