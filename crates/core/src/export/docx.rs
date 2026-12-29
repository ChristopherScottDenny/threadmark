//! Offline DOCX rendering. No destination is opened until the caller has a complete package.
mod package;

use super::{Content, Manuscript};
use crate::error::{Result, ThreadmarkError};
use pulldown_cmark::{Event, Tag, TagEnd};
use quick_xml::escape::escape;

/// Built-in Word layouts.
#[derive(Clone, Copy, Debug, Default)]
pub enum Preset {
    /// Double-spaced submission copy.
    #[default]
    StandardManuscript,
    /// More compact layout for readers.
    ReadingCopy,
}

/// Per-export settings. No changes are made to the source book.
#[derive(Debug, Default)]
pub struct Options {
    /// Layout and default scene separator.
    pub preset: Preset,
    /// Include an unnumbered title page before the first chapter.
    pub title_page: bool,
    /// Literal replacement for the preset's scene separator.
    pub scene_separator: Option<String>,
}

/// Render with Standard Manuscript settings and no title page.
pub fn render(manuscript: &Manuscript) -> Result<Vec<u8>> {
    render_with_options(manuscript, &Options::default())
}

/// Render an editable Word document with the selected layout.
pub fn render_with_options(manuscript: &Manuscript, options: &Options) -> Result<Vec<u8>> {
    let separator = options
        .scene_separator
        .as_deref()
        .unwrap_or(match options.preset {
            Preset::StandardManuscript => "#",
            Preset::ReadingCopy => "* * *",
        });
    validate(separator)?;
    if manuscript.chapters.is_empty() {
        return Err(ThreadmarkError::Export("No chapters to export".into()));
    }
    let mut writer = Writer::default();
    for (index, chapter) in manuscript.chapters.iter().enumerate() {
        writer.paragraph("Heading1", index != 0);
        writer.text(&chapter.title, false)?;
        writer.close();
        for item in &chapter.body {
            match item {
                Content::SceneBreak if writer.tags.is_empty() => {
                    writer.paragraph("SceneBreak", false);
                    writer.text(separator, false)?;
                    writer.close();
                }
                Content::SceneBreak => return Err(invalid()),
                Content::Markdown(event) => writer.event(event)?,
            }
        }
        if !writer.tags.is_empty() {
            return Err(invalid());
        }
        writer.close();
    }
    package::finish(
        &writer.body,
        &writer.links,
        &writer.lists,
        manuscript,
        options,
    )
}

fn invalid() -> ThreadmarkError {
    ThreadmarkError::Export("Invalid manuscript structure".into())
}

fn validate(value: &str) -> Result<()> {
    if value.chars().any(
        |c| matches!(c,'\0'..='\u{8}'|'\u{b}'|'\u{c}'|'\u{e}'..='\u{1f}'|'\u{fffe}'|'\u{ffff}'),
    ) {
        return Err(ThreadmarkError::Export(
            "Invalid XML character in manuscript".into(),
        ));
    }
    Ok(())
}

#[derive(Default)]
struct Writer {
    body: String,
    links: String,
    lists: Vec<Option<u64>>,
    list_ids: Vec<usize>,
    tags: Vec<TagEnd>,
    open: bool,
    number_next: bool,
    hyperlink: bool,
}

impl Writer {
    fn close(&mut self) {
        if self.open {
            self.body.push_str("</w:p>");
            self.open = false;
        }
    }

    fn paragraph(&mut self, style: &str, new_page: bool) {
        self.close();
        self.open = true;
        self.body
            .push_str(&format!(r#"<w:p><w:pPr><w:pStyle w:val="{style}"/>"#));
        if new_page {
            self.body.push_str("<w:pageBreakBefore/>");
        }
        let numbered = std::mem::take(&mut self.number_next);
        if let Some(id) = self.list_ids.last().filter(|_| numbered) {
            self.body.push_str(&format!(
                r#"<w:numPr><w:ilvl w:val="0"/><w:numId w:val="{id}"/></w:numPr>"#
            ));
        }
        let quotes = self
            .tags
            .iter()
            .filter(|t| matches!(t, TagEnd::BlockQuote(_)))
            .count();
        let left = 720 * (quotes + self.list_ids.len());
        if left > 0 {
            let hanging = if numbered { 360 } else { 0 };
            self.body.push_str(&format!(
                r#"<w:ind w:left="{left}" w:hanging="{hanging}"/>"#
            ));
        }
        if style == "SceneBreak" {
            self.body.push_str(r#"<w:jc w:val="center"/>"#);
        }
        self.body.push_str("</w:pPr>");
    }

    // Tight list items have inline events without a surrounding paragraph.
    fn ensure_paragraph(&mut self) {
        if !self.open {
            let quote = self.tags.iter().any(|t| matches!(t, TagEnd::BlockQuote(_)));
            self.paragraph(
                if quote {
                    "Quote"
                } else if self.list_ids.is_empty() {
                    "BodyText"
                } else {
                    "Normal"
                },
                false,
            );
        }
    }

    fn text(&mut self, text: &str, code: bool) -> Result<()> {
        validate(text)?;
        self.ensure_paragraph();
        self.body.push_str("<w:r><w:rPr>");
        if code {
            self.body
                .push_str(r#"<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>"#);
        }
        if self.tags.contains(&TagEnd::Strong) {
            self.body.push_str("<w:b/>");
        }
        if self.tags.contains(&TagEnd::Emphasis) {
            self.body.push_str("<w:i/>");
        }
        if self.hyperlink {
            self.body
                .push_str(r#"<w:color w:val="0563C1"/><w:u w:val="single"/>"#);
        }
        self.body.push_str("</w:rPr>");
        for chunk in text.split_inclusive(['\n', '\t']) {
            let value = chunk.trim_end_matches(['\n', '\t']);
            if !value.is_empty() {
                self.body.push_str(r#"<w:t xml:space="preserve">"#);
                self.body.push_str(&escape(value));
                self.body.push_str("</w:t>");
            }
            if chunk.ends_with('\n') {
                self.body.push_str("<w:br/>");
            }
            if chunk.ends_with('\t') {
                self.body.push_str("<w:tab/>");
            }
        }
        self.body.push_str("</w:r>");
        Ok(())
    }

    fn event(&mut self, event: &Event<'_>) -> Result<()> {
        match event {
            Event::Start(tag) => {
                match tag {
                    Tag::Paragraph => self.ensure_paragraph(),
                    Tag::Heading { level, .. } => {
                        self.paragraph(&format!("Heading{}", *level as u8), false)
                    }
                    Tag::CodeBlock(_) => self.paragraph("Code", false),
                    Tag::BlockQuote(_) => self.close(),
                    Tag::List(start) => {
                        self.close();
                        self.lists.push(*start);
                        self.list_ids.push(self.lists.len());
                    }
                    Tag::Item => {
                        if self.list_ids.is_empty() {
                            return Err(invalid());
                        }
                        self.close();
                        self.number_next = true;
                    }
                    Tag::Link { dest_url, .. } => {
                        self.ensure_paragraph();
                        validate(dest_url)?;
                        // Keep local paths and active URL schemes out of external relationships.
                        if dest_url.split_once(':').is_some_and(|(scheme, _)| {
                            matches!(
                                scheme.to_ascii_lowercase().as_str(),
                                "https" | "http" | "mailto"
                            )
                        }) {
                            let id = self.links.len();
                            let target = escape(dest_url.as_ref());
                            let office = package::OFFICE;
                            self.links.push_str(&format!(r#"<Relationship Id="link{id}" Type="{office}/hyperlink" Target="{target}" TargetMode="External"/>"#));
                            self.body
                                .push_str(&format!(r#"<w:hyperlink r:id="link{id}">"#));
                            self.hyperlink = true;
                        }
                    }
                    Tag::Strong | Tag::Emphasis | Tag::Image { .. } => {}
                    _ => return Err(invalid()),
                }
                self.tags.push(tag.to_end());
            }
            Event::End(end) => {
                if self.tags.pop() != Some(*end) {
                    return Err(invalid());
                }
                match end {
                    TagEnd::Link if self.hyperlink => {
                        self.body.push_str("</w:hyperlink>");
                        self.hyperlink = false;
                    }
                    TagEnd::List(_) => {
                        self.close();
                        self.list_ids.pop();
                    }
                    TagEnd::Item => {
                        self.close();
                        self.number_next = false;
                    }
                    TagEnd::Paragraph
                    | TagEnd::Heading(_)
                    | TagEnd::BlockQuote(_)
                    | TagEnd::CodeBlock => self.close(),
                    _ => {}
                }
            }
            Event::Text(t) => self.text(t, false)?,
            Event::Code(t) => self.text(t, true)?,
            Event::SoftBreak => self.text(" ", false)?,
            Event::HardBreak => self.text("\n", false)?,
            Event::Rule => {
                self.ensure_paragraph();
                self.text("———", false)?;
                self.close();
            }
            _ => return Err(invalid()),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
