//! Offline reading copies rendered with Typst and bundled fonts.
use super::{Content, Manuscript};
use crate::error::{Result, ThreadmarkError};
use pulldown_cmark::{Event, Tag, TagEnd};
use typst_as_lib::{typst_kit_options::TypstKitFontOptions, TypstEngine};

/// Render a complete reading copy in memory before opening any destination.
pub fn render(book: &Manuscript) -> Result<Vec<u8>> {
    let engine = TypstEngine::builder()
        .main_file(source(book)?)
        .search_fonts_with(
            TypstKitFontOptions::default()
                .include_system_fonts(false)
                .include_embedded_fonts(true),
        )
        .build();
    let document = engine
        .compile()
        .output
        .map_err(|e| ThreadmarkError::Export(format!("Typst layout failed: {e}")))?;
    typst_pdf::pdf(&document, &Default::default())
        .map_err(|errors| ThreadmarkError::Export(format!("PDF encoding failed: {errors:?}")))
}

// Only fixed layout instructions enter markup. Wrap every user string in
// a Typst text call, including chapter names and inline code.
fn literal(output: &mut String, value: &str) {
    output.push_str("#text(\"");
    for c in value.chars() {
        match c {
            '"' | '\\' => {
                output.push('\\');
                output.push(c);
            }
            '\n' => output.push_str("\\n"),
            '\r' => output.push_str("\\r"),
            '\t' => output.push_str("\\t"),
            _ => output.push(c),
        }
    }
    output.push_str("\")");
}

fn source(book: &Manuscript) -> Result<String> {
    if book.chapters.is_empty() {
        return Err(ThreadmarkError::Export("No chapters to export".into()));
    }
    let mut out = String::from(
        r#"#set page(paper: "us-letter", margin: 1in, numbering: "1", header: align(center)[ "#,
    );
    literal(&mut out, &book.title);
    out.push_str("])\n#set text(size: 12pt)\n#set par(leading: 0.8em)\n");
    for (i, chapter) in book.chapters.iter().enumerate() {
        if i > 0 {
            out.push_str("\n#pagebreak()\n");
        }
        out.push_str("#heading(level: 1)[");
        literal(&mut out, &chapter.title);
        out.push_str("]\n\n");
        for item in &chapter.body {
            let event = match item {
                Content::SceneBreak => {
                    out.push_str("\n\n#align(center)[∗ ∗ ∗]\n\n");
                    continue;
                }
                Content::Markdown(event) => event,
            };
            match event {
                Event::Text(t) | Event::Code(t) => literal(&mut out, t),
                Event::SoftBreak => out.push(' '),
                Event::HardBreak => out.push_str("#linebreak()"),
                Event::Start(Tag::Strong) => out.push_str("#strong["),
                Event::Start(Tag::Emphasis) => out.push_str("#emph["),
                Event::Start(Tag::Heading { .. }) => out.push_str("#heading(level: 2)["),
                Event::Start(Tag::BlockQuote(_)) => out.push_str("#block(inset: (left: 2em))["),
                Event::End(TagEnd::Strong | TagEnd::Emphasis) => out.push(']'),
                Event::End(TagEnd::Heading(_) | TagEnd::BlockQuote(_)) => out.push_str("]\n\n"),
                Event::End(TagEnd::Paragraph | TagEnd::CodeBlock) => out.push_str("\n\n"),
                Event::Start(Tag::Paragraph | Tag::Link { .. })
                | Event::End(TagEnd::Link)
                | Event::Start(Tag::CodeBlock(_)) => {}
                _ => {
                    return Err(ThreadmarkError::Export(
                        "This PDF layout supports prose, headings, quotes and scene breaks only"
                            .into(),
                    ))
                }
            }
        }
    }
    // Until the compiler resolves review markup, avoid publishing drafts
    // containing possible private notes or deleted passages.
    if ["%%", "{++", "{--", "{~~", "{>>", "{=="]
        .iter()
        .any(|marker| out.contains(marker))
    {
        return Err(ThreadmarkError::Export(
            "Resolve possible review markup or %% notes before PDF export".into(),
        ));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::export::{compile, Source};

    #[test]
    fn refuses_unresolved_review_markup() -> Result<()> {
        for markdown in ["%% private %%", "{>>editor<<}", "{--deleted--}"] {
            let book = compile(
                "Book",
                None,
                &[Source {
                    path: "Chapters/a.md",
                    markdown,
                }],
                None,
            )?;
            assert!(source(&book).is_err());
        }
        Ok(())
    }

    #[test]
    fn reading_copy_treats_typst_as_prose() -> Result<()> {
        let book = compile("Book", None, &[
            Source { path: "Chapters/one.md", markdown: "---\ntitle: 'First'\n---\n*Café* **words** [[Alice]]\n\n---\n\n> Quote\n\n`\")] #panic(\"stop\")`" },
            Source { path: "Chapters/two.md", markdown: "Second" }
        ], None)?;
        let markup = source(&book)?;
        assert_eq!(markup.matches("#pagebreak()").count(), 1);
        assert!(markup.contains("∗ ∗ ∗"));
        assert!(!markup.contains("title:"));
        assert!(render(&book)?.starts_with(b"%PDF-"));
        Ok(())
    }
}
