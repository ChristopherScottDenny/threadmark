//! Open Packaging Convention parts for a standalone Word document.
use super::{validate, Manuscript, Options, Preset};
use crate::error::{Result, ThreadmarkError};
use crate::export::clean;
use quick_xml::escape::escape;
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

const TYPES: &str = r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
</Types>"#;
const RELS: &str = "http://schemas.openxmlformats.org/package/2006/relationships";
pub(super) const OFFICE: &str =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const WORD: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

// Word uses half-points for type, 240ths of a line for automatic line
// spacing, and twips for margins and indents.
fn styles(preset: Preset) -> String {
    let (font, size, line, indent) = match preset {
        Preset::StandardManuscript => ("Times New Roman", 24, 480, 720),
        Preset::ReadingCopy => ("Georgia", 22, 360, 360),
    };
    let mut xml = format!(
        r#"<w:styles xmlns:w="{WORD}">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>
<w:pPr><w:spacing w:before="0" w:after="0" w:line="{line}" w:lineRule="auto"/></w:pPr>
<w:rPr><w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="{font}"/><w:sz w:val="{size}"/><w:szCs w:val="{size}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/><w:basedOn w:val="Normal"/>
<w:pPr><w:ind w:firstLine="{indent}"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>
<w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>"#
    );
    for (name, properties) in [
        ("Quote", "<w:i/>"),
        (
            "Code",
            r#"<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>"#,
        ),
        ("SceneBreak", ""),
    ] {
        xml.push_str(&format!(r#"<w:style w:type="paragraph" w:styleId="{name}"><w:name w:val="{name}"/><w:basedOn w:val="Normal"/><w:rPr>{properties}</w:rPr></w:style>"#));
    }
    for level in 1..=6 {
        let outline = level - 1;
        let size = 38 - 2 * level;
        xml.push_str(&format!(
            r#"<w:style w:type="paragraph" w:styleId="Heading{level}">
<w:name w:val="heading {level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
<w:pPr><w:keepNext/><w:outlineLvl w:val="{outline}"/></w:pPr>
<w:rPr><w:b/><w:sz w:val="{size}"/></w:rPr></w:style>"#
        ));
    }
    xml.push_str("</w:styles>");
    xml
}

fn numbering(lists: &[Option<u64>]) -> String {
    let mut xml = format!(r#"<w:numbering xmlns:w="{WORD}">"#);
    for (id, kind, label) in [(0, "bullet", "•"), (1, "decimal", "%1.")] {
        xml.push_str(&format!(
            r#"<w:abstractNum w:abstractNumId="{id}"><w:lvl w:ilvl="0">
<w:start w:val="1"/><w:numFmt w:val="{kind}"/><w:lvlText w:val="{label}"/><w:lvlJc w:val="left"/>
</w:lvl></w:abstractNum>"#
        ));
    }
    for (index, start) in lists.iter().enumerate() {
        let id = index + 1;
        let kind = usize::from(start.is_some());
        xml.push_str(&format!(
            r#"<w:num w:numId="{id}"><w:abstractNumId w:val="{kind}"/>"#
        ));
        if let Some(value) = start {
            xml.push_str(&format!(
                r#"<w:lvlOverride w:ilvl="0"><w:startOverride w:val="{value}"/></w:lvlOverride>"#
            ));
        }
        xml.push_str("</w:num>");
    }
    xml.push_str("</w:numbering>");
    xml
}

fn header(title: &str, author: Option<&str>) -> String {
    let credit = author
        .map(|name| format!("{} / ", escape(name)))
        .unwrap_or_default();
    let title = escape(title);
    format!(
        r#"<w:hdr xmlns:w="{WORD}"><w:p>
<w:pPr><w:spacing w:line="240" w:lineRule="auto"/><w:jc w:val="right"/></w:pPr>
<w:r><w:t xml:space="preserve">{credit}{title} / </w:t></w:r>
<w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple>
</w:p></w:hdr>"#
    )
}

fn title_page(
    title: &str,
    subtitle: Option<&str>,
    author: Option<&str>,
    margins: &str,
) -> Result<String> {
    // End the section on the last line of the title page. The following
    // section alone references the running header and restarts numbering.
    let mut lines = [
        Some(("Title", title)),
        subtitle.map(|s| ("Normal", s)),
        author.map(|s| ("Normal", s)),
    ]
    .into_iter()
    .flatten()
    .peekable();
    let mut page = String::new();
    while let Some((style, text)) = lines.next() {
        validate(text)?;
        page.push_str(&format!(
            r#"<w:p><w:pPr><w:pStyle w:val="{style}"/><w:jc w:val="center"/>"#
        ));
        if lines.peek().is_none() {
            page.push_str(&format!(
                r#"<w:sectPr>{margins}<w:vAlign w:val="center"/></w:sectPr>"#
            ));
        }
        page.push_str(&format!(
            "</w:pPr><w:r><w:t>{}</w:t></w:r></w:p>",
            escape(text)
        ));
    }
    Ok(page)
}

pub(super) fn finish(
    body: &str,
    links: &str,
    lists: &[Option<u64>],
    book: &Manuscript,
    settings: &Options,
) -> Result<Vec<u8>> {
    let margin = match settings.preset {
        Preset::StandardManuscript => 1440,
        Preset::ReadingCopy => 1080,
    };
    let margins = format!(
        r#"<w:pgMar w:top="{margin}" w:right="{margin}" w:bottom="{margin}" w:left="{margin}" w:header="720" w:footer="720" w:gutter="0"/>"#
    );
    let title = clean(Some(&book.title)).unwrap_or("Untitled");
    let author = clean(book.author.as_deref());
    validate(title)?;
    if let Some(name) = author {
        validate(name)?;
    }
    let cover = if settings.title_page {
        title_page(title, clean(book.subtitle.as_deref()), author, &margins)?
    } else {
        String::new()
    };
    let root = format!(
        r#"<Relationships xmlns="{RELS}"><Relationship Id="doc" Type="{OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>"#
    );
    let rels = format!(
        r#"<Relationships xmlns="{RELS}">
<Relationship Id="styles" Type="{OFFICE}/styles" Target="styles.xml"/>
<Relationship Id="numbering" Type="{OFFICE}/numbering" Target="numbering.xml"/>
<Relationship Id="header" Type="{OFFICE}/header" Target="header1.xml"/>
{links}</Relationships>"#
    );
    let document = format!(
        r#"<w:document xmlns:w="{WORD}" xmlns:r="{OFFICE}"><w:body>{cover}{body}
<w:sectPr><w:headerReference w:type="default" r:id="header"/>{margins}<w:pgNumType w:start="1"/></w:sectPr>
</w:body></w:document>"#
    );
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let failure = |e: zip::result::ZipError| ThreadmarkError::Export(e.to_string());
    for (path, xml) in [
        ("[Content_Types].xml", TYPES),
        ("_rels/.rels", &root),
        ("word/document.xml", &document),
        ("word/_rels/document.xml.rels", &rels),
        ("word/styles.xml", &styles(settings.preset)),
        ("word/header1.xml", &header(title, author)),
        ("word/numbering.xml", &numbering(lists)),
    ] {
        zip.start_file(path, options).map_err(failure)?;
        zip.write_all(xml.as_bytes())?;
    }
    Ok(zip.finish().map_err(failure)?.into_inner())
}
