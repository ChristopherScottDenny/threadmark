//! Render explicitly selected chapter files into a new PDF.
use std::{env, fs, io::Write, path::PathBuf};
use threadmark_core::export::{compile, pdf, Source};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = env::args_os().skip(1).map(PathBuf::from);
    let output = args
        .next()
        .ok_or("Usage: reading_copy OUTPUT.pdf CHAPTER.md ...")?;
    if !output
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
    {
        return Err("Choose a .pdf destination".into());
    }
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
    let bytes = pdf::render(&compile(title, None, &sources, None)?)?;
    fs::File::create_new(output)?.write_all(&bytes)?;
    Ok(())
}
