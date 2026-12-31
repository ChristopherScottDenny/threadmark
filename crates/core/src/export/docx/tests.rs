use super::*;
use crate::export::{compile, Source};
use std::{
    collections::HashMap,
    io::{Cursor, Read},
};

fn sample_book() -> Result<Manuscript> {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/export");
    let book = crate::goals::book::load(&root)?;
    // Supply the chapters backwards to exercise the manuscript ordering.
    let paths = [
        "Chapters/ashore.md",
        "StoryBible/Characters/keeper.md",
        "StoryBible/Characters/Nolan Voss.md",
        "Plot Threads/5bd86355-8964-4ff9-b097-79ca3a2d3041.md",
        "Chapters/arrival.md",
    ];
    let texts = paths
        .iter()
        .map(|path| std::fs::read_to_string(root.join(path)))
        .collect::<std::io::Result<Vec<_>>>()?;
    let files = paths
        .iter()
        .zip(&texts)
        .map(|(path, markdown)| Source { path, markdown })
        .collect::<Vec<_>>();
    let book = compile("Fixture", Some(&book), &files, None)?;
    Ok(book)
}

#[test]
#[ignore = "requires LibreOffice and Python with pypdf"]
fn libreoffice_renders_docx() -> std::io::Result<()> {
    use std::io::Write;
    use std::process::{Command, Stdio};

    let book = sample_book().expect("compile the DOCX fixture");
    for (mode, options) in [
        ("standard", Options::default()),
        (
            "reading",
            Options {
                preset: Preset::ReadingCopy,
                title_page: true,
                scene_separator: None,
            },
        ),
    ] {
        let bytes = render_with_options(&book, &options).expect("render the DOCX fixture");
        let mut child = Command::new("python3")
            .arg("tests/render_docx.py")
            .arg(mode)
            .stdin(Stdio::piped())
            .spawn()?;
        child.stdin.take().expect("piped stdin").write_all(&bytes)?;
        assert!(
            child.wait()?.success(),
            "LibreOffice rendering check failed"
        );
    }
    Ok(())
}

#[test]
fn editable_package() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let book = sample_book()?;
    check_package(&read_parts(render(&book)?)?, "#");
    let reading = Options {
        preset: Preset::ReadingCopy,
        ..Options::default()
    };
    check_package(&read_parts(render_with_options(&book, &reading)?)?, "* * *");
    Ok(())
}

fn read_parts(
    bytes: Vec<u8>,
) -> std::result::Result<HashMap<String, String>, Box<dyn std::error::Error>> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes))?;
    let mut parts = HashMap::new();
    assert_eq!(zip.len(), 7);
    for i in 0..zip.len() {
        let mut part = zip.by_index(i)?;
        let mut xml = String::new();
        part.read_to_string(&mut xml)?;
        for hidden in [
            "private",
            "The fourth call",
            "Three missed calls",
            "The ferryman answers",
            "7352fb90",
            "c618504c",
            "5bd86355",
        ] {
            assert!(
                !xml.contains(hidden),
                "{hidden} leaked into {}",
                part.name()?
            );
        }
        let mut reader = quick_xml::Reader::from_str(&xml);
        while reader.read_event()? != quick_xml::events::Event::Eof {}
        parts.insert(part.name()?.into_owned(), xml);
    }
    Ok(parts)
}

fn check_package(parts: &HashMap<String, String>, separator: &str) {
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
        "Fog &amp; &lt;static&gt;",
        "Nolan Voss",
        "Last sailing",
        "midnight",
        "<w:b/>",
        "<w:i/>",
        "<w:br/>",
        "<w:hyperlink r:id=\"link0\"",
        "xml:space=\"preserve\"",
        "a &lt; b &amp; c",
        ">Nolan</w:t>",
        "Bienvenue à bord !",
        "¿Dónde está el faro?",
        ">Éva</w:t>",
        ">Mara</w:t>",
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
    assert_eq!(doc.matches("Fog &amp;").count(), 1);
    let pages: Vec<_> = doc.split("<w:pageBreakBefore/>").collect();
    assert_eq!(pages.len(), 2);
    assert!(pages[0].contains("Fog &amp;"));
    assert!(pages[1].contains("The Return"));
    assert!(pages[0].contains(">Nolan Voss</w:t>"));
    assert!(pages[0].contains(&format!(">{separator}</w:t>")));
    assert!(pages[1].contains("Mara waved"));
    assert!(pages[1].contains("Then I’ve got the better excuse"));
    assert!(!doc.contains("[["));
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

#[test]
fn layout_presets() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let book = sample_book()?;
    for (preset, font, size, spacing, indent, margin, separator) in [
        (
            Preset::StandardManuscript,
            "Times New Roman",
            24,
            480,
            720,
            1440,
            "#",
        ),
        (Preset::ReadingCopy, "Georgia", 22, 360, 360, 1080, "* * *"),
    ] {
        let options = Options {
            preset,
            ..Options::default()
        };
        let parts = read_parts(render_with_options(&book, &options)?)?;
        let styles = &parts["word/styles.xml"];
        let doc = &parts["word/document.xml"];
        assert!(styles.contains(&format!(r#"w:ascii="{font}" w:hAnsi="{font}""#)));
        assert!(styles.contains(&format!(r#"<w:sz w:val="{size}"/>"#)));
        assert!(styles.contains(&format!(r#"w:line="{spacing}" w:lineRule="auto""#)));
        assert_eq!(styles.matches("w:firstLine").count(), 1);
        let body_style = styles
            .split_once(r#"w:styleId="BodyText""#)
            .unwrap()
            .1
            .split_once("</w:style>")
            .unwrap()
            .0;
        assert!(body_style.contains(&format!(r#"w:firstLine="{indent}""#)));
        assert!(doc.contains(r#"<w:pStyle w:val="BodyText"/>"#));
        assert!(doc.contains(&format!(
            r#"<w:pgMar w:top="{margin}" w:right="{margin}" w:bottom="{margin}" w:left="{margin}""#
        )));
        assert_eq!(doc.matches("<w:sectPr>").count(), 1);
        assert!(!doc.contains("A &lt;story&gt;"));
        assert!(doc.contains(r#"<w:pStyle w:val="SceneBreak"/><w:jc w:val="center"/>"#));
        assert!(doc.contains(&format!(">{separator}</w:t>")));
        assert!(doc.contains(r#"<w:headerReference w:type="default" r:id="header"/>"#));
        assert!(doc.contains(r#"<w:pgNumType w:start="1"/>"#));
        assert!(parts["[Content_Types].xml"].contains("/word/header1.xml"));
        assert!(parts["word/_rels/document.xml.rels"].contains(r#"Target="header1.xml""#));
        let header = &parts["word/header1.xml"];
        assert!(header.contains("A &amp; B / Last Ferry / "));
        assert!(header.contains(r#"w:instr="PAGE""#));
    }
    Ok(())
}

#[test]
fn cover_and_separator_overrides() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let mut book = sample_book()?;
    let mut options = Options {
        title_page: true,
        scene_separator: Some("<&>".into()),
        ..Options::default()
    };
    let parts = read_parts(render_with_options(&book, &options)?)?;
    let doc = &parts["word/document.xml"];
    let (cover, body) = doc.split_once(r#"<w:pStyle w:val="Heading1""#).unwrap();
    assert!(cover.contains(">Last Ferry</w:t>"));
    assert!(cover.contains("A &lt;story&gt;"));
    assert!(!cover.contains("headerReference"));
    assert!(cover.contains("A &amp; B"));
    assert!(body.contains(">&lt;&amp;&gt;</w:t>"));
    assert!(!body.contains(">#</w:t>"));
    book.author = None;
    book.subtitle = None;
    book.title.clear();
    let parts = read_parts(render_with_options(&book, &options)?)?;
    assert!(parts["word/document.xml"].contains(">Untitled</w:t>"));
    assert!(parts["word/header1.xml"].contains(">Untitled / "));
    options.scene_separator = Some("\u{1}".into());
    assert!(matches!(
        render_with_options(&book, &options),
        Err(ThreadmarkError::Export(_))
    ));
    Ok(())
}
