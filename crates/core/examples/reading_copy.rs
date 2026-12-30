//! Render explicitly selected chapter files into a new PDF or EPUB.
use std::{env, fs, io::Write, path::PathBuf};
use threadmark_core::export::{compile, Source};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = env::args_os().skip(1).map(PathBuf::from);
    let output = args
        .next()
        .ok_or("Usage: reading_copy OUTPUT.pdf|OUTPUT.epub CHAPTER.md ...")?;
    let format = output
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mut chapters = Vec::new();
    for path in args {
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or("Invalid chapter filename")?;
        if !name.to_ascii_lowercase().ends_with(".md") {
            return Err("Expected Markdown chapters".into());
        }
        chapters.push((format!("Chapters/{name}"), fs::read_to_string(path)?));
    }
    let sources: Vec<_> = chapters
        .iter()
        .map(|(path, markdown)| Source { path, markdown })
        .collect();
    let title = output
        .file_stem()
        .and_then(|n| n.to_str())
        .unwrap_or("Reading Copy");
    let book = compile(title, None, &sources, None)?;
    let bytes = render(&format, &book)?;
    fs::File::create_new(output)?.write_all(&bytes)?;
    Ok(())
}

fn render(
    format: &str,
    _book: &threadmark_core::export::Manuscript,
) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    match format {
        #[cfg(feature = "epub")]
        "epub" => Ok(threadmark_core::export::epub::render(_book)?),
        #[cfg(feature = "pdf")]
        "pdf" => Ok(threadmark_core::export::pdf::render(_book)?),
        _ => Err("Enable the matching pdf or epub feature and choose that file extension".into()),
    }
}
