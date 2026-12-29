//! Open Packaging Convention parts for a standalone Word document.
use crate::error::{Result, ThreadmarkError};
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

const TYPES: &str = r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>"#;
const RELS: &str = "http://schemas.openxmlformats.org/package/2006/relationships";
pub(super) const OFFICE: &str =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const WORD: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

fn styles() -> String {
    let mut xml = format!(
        r#"<w:styles xmlns:w="{WORD}">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>"#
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

pub(super) fn finish(body: &str, links: &str, lists: &[Option<u64>]) -> Result<Vec<u8>> {
    let root = format!(
        r#"<Relationships xmlns="{RELS}"><Relationship Id="doc" Type="{OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>"#
    );
    let rels = format!(
        r#"<Relationships xmlns="{RELS}">
<Relationship Id="styles" Type="{OFFICE}/styles" Target="styles.xml"/>
<Relationship Id="numbering" Type="{OFFICE}/numbering" Target="numbering.xml"/>
{links}</Relationships>"#
    );
    let document = format!(
        r#"<w:document xmlns:w="{WORD}" xmlns:r="{OFFICE}"><w:body>{body}</w:body></w:document>"#
    );
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let failure = |e: zip::result::ZipError| ThreadmarkError::Export(e.to_string());
    for (path, xml) in [
        ("[Content_Types].xml", TYPES),
        ("_rels/.rels", &root),
        ("word/document.xml", &document),
        ("word/_rels/document.xml.rels", &rels),
        ("word/styles.xml", &styles()),
        ("word/numbering.xml", &numbering(lists)),
    ] {
        zip.start_file(path, options).map_err(failure)?;
        zip.write_all(xml.as_bytes())?;
    }
    Ok(zip.finish().map_err(failure)?.into_inner())
}
