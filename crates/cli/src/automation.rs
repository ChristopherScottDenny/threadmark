use super::{
    args::{Export, Format, Target},
    fail, print_output, report, ResultCli,
};
use serde_json::json;
use std::{
    io::Write,
    path::{Path, PathBuf},
};
use threadmark_core::{
    export::{docx, epub, pdf},
    index, manuscript, proofing,
};

fn is_vault(path: &Path) -> bool {
    path.join("Chapters").is_dir() && path.join("StoryBible").is_dir()
}

pub fn discover() -> ResultCli<PathBuf> {
    std::env::current_dir()
        .map_err(fail)?
        .ancestors()
        .find(|p| is_vault(p))
        .map(Path::to_owned)
        .ok_or_else(|| {
            (
                1,
                "No enclosing Threadmark vault. Provide a vault path.".into(),
            )
        })
}

impl Target {
    pub fn root(&self) -> ResultCli<PathBuf> {
        let root = match &self.vault {
            Some(path) => path.canonicalize().map_err(fail)?,
            // Plot writes compare canonical parent paths. On Windows current_dir
            // can omit the verbatim prefix that canonicalize adds.
            None => discover()?.canonicalize().map_err(fail)?,
        };
        if !is_vault(&root) {
            return Err((1, format!("{} is not a Threadmark vault", root.display())));
        }
        for name in [
            "Chapters",
            "StoryBible",
            ".threadmark",
            "book.yaml",
            ".gitignore",
            "StoryBible/Characters",
            "StoryBible/Places",
            "StoryBible/Items",
        ] {
            if root.join(name).is_symlink() {
                return Err((1, format!("Linked vault path: {name}")));
            }
        }
        Ok(root)
    }
}

pub fn outline(target: Target, scenes: bool) -> ResultCli {
    let chapters = manuscript::chapters(&target.root()?, scenes).map_err(fail)?;
    let words: usize = chapters.iter().map(|c| c.words).sum();
    if target.json {
        return report(&json!({"chapters":chapters,"words":words}));
    }
    let mut lines = vec![format!("{} chapters, {words} words", chapters.len())];
    for c in chapters {
        lines.push(format!("{}\t{}\t{} words", c.path, c.title, c.words));
        for s in c.scenes.unwrap_or_default() {
            lines.push(format!("  {}. {}", s.number, s.title));
        }
    }
    print_output(&lines.join("\n"))
}

pub fn search(target: Target, request: index::search::Request) -> ResultCli {
    let root = target.root()?;
    let index = index::refresh_editor(&root).map_err(fail)?;
    let files = index::search::search(&root, &request).map_err(|e| match e {
        threadmark_core::error::ThreadmarkError::SearchSyntax { .. } => (2, e.to_string()),
        _ => fail(e),
    })?;
    if target.json {
        report(&json!({"files":files,"skipped":index.skipped}))?
    } else {
        let mut lines = vec![format!("{} matching files", files.len())];
        for file in files {
            lines.push(file.path);
            for p in file.passages {
                lines.push(format!("  {}: {}", p.ordinal + 1, p.text))
            }
        }
        print_output(&lines.join("\n"))?;
    }
    if !index.skipped.is_empty() {
        return Err((
            3,
            format!("Skipped invalid documents: {}", index.skipped.join(", ")),
        ));
    }
    Ok(())
}

pub fn lint(target: Target, dialect: Option<&str>) -> ResultCli {
    let root = target.root()?;
    let settings = if dialect.is_none() {
        Some(threadmark_core::preferences::resolved(Some(&root)).map_err(fail)?)
    } else {
        None
    };
    let dialect = proofing::dialect(
        dialect
            .or_else(|| settings.as_ref()?.effective["proofreading"]["language"].as_str())
            .unwrap_or("US"),
    );
    let findings = proofing::lint(&root, dialect).map_err(fail)?;
    if target.json {
        report(&json!({"findings":findings}))?
    } else {
        let mut lines = vec![format!("{} findings", findings.len())];
        for f in &findings {
            let d = &f.diagnostic;
            lines.push(format!(
                "{}:{}:{} [{}] {}",
                f.path,
                f.paragraph + 1,
                d.start + 1,
                d.rule,
                d.message
            ));
        }
        print_output(&lines.join("\n"))?;
    }
    if findings.is_empty() {
        Ok(())
    } else {
        Err((3, "Proofreading findings".into()))
    }
}

pub fn export(args: Export) -> ResultCli {
    let root = args.target.root()?;
    let path = &args.output;
    let extension = path
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let format = match extension.as_str() {
        "docx" => Format::Docx,
        "pdf" => Format::Pdf,
        "epub" => Format::Epub,
        _ => return Err((2, "Use a .docx, .epub or .pdf output filename".into())),
    };
    if args.format.is_some_and(|f| f != format) {
        return Err((2, "Output extension must match --format".into()));
    }
    if format != Format::Docx
        && (args.preset.is_some() || args.title_page || args.scene_separator.is_some())
    {
        return Err((
            2,
            "Preset, title page and scene separator require DOCX".into(),
        ));
    }
    if path.is_symlink() || path.try_exists().map_err(fail)? && (!args.force || !path.is_file()) {
        return Err((
            1,
            "Choose a new output file or use --force for a regular file".into(),
        ));
    }
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    if !parent.is_dir() {
        return Err((1, "Output directory does not exist".into()));
    }
    let selected = args.chapter.iter().map(String::as_str).collect::<Vec<_>>();
    let manuscript =
        manuscript::compile(&root, (!selected.is_empty()).then_some(&selected)).map_err(fail)?;
    let bytes = match format {
        Format::Pdf => pdf::render(&manuscript),
        Format::Epub => epub::render(&manuscript),
        Format::Docx => docx::render_with_options(
            &manuscript,
            &docx::Options {
                preset: if args.preset.as_deref() == Some("reading-copy") {
                    docx::Preset::ReadingCopy
                } else {
                    docx::Preset::StandardManuscript
                },
                title_page: args.title_page,
                scene_separator: args.scene_separator,
            },
        ),
    }
    .map_err(fail)?;
    if !args.dry_run {
        let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(fail)?;
        tmp.write_all(&bytes).map_err(fail)?;
        tmp.as_file().sync_all().map_err(fail)?;
        if args.force {
            tmp.persist(path)
        } else {
            tmp.persist_noclobber(path)
        }
        .map_err(fail)?;
    }
    if args.target.json {
        return report(
            &json!({"output":path.to_string_lossy(),"format":extension,"bytes":bytes.len(),"chapters":manuscript.chapters.len(),"dry_run":args.dry_run}),
        );
    }
    print_output(&format!(
        "{} {} ({} bytes)",
        if args.dry_run { "Would write" } else { "Wrote" },
        path.display(),
        bytes.len()
    ))
}

pub fn health(target: Target, chapter: Option<String>) -> ResultCli {
    use threadmark_core::health;
    let root = target.root()?;
    let prefs = health::Preferences::for_vault(Some(&root)).map_err(fail)?;
    let chapters = health::saved(&root, &prefs, chapter.as_deref()).map_err(fail)?;
    if target.json {
        return report(&json!({"enabled":prefs.enabled,"checks":prefs.checks,"chapters":chapters}));
    }
    if !prefs.enabled {
        return print_output("Chapter Health disabled");
    }
    if prefs.checks.is_empty() {
        return print_output("No checks selected");
    }
    let unit = if chapters.len() == 1 {
        "chapter"
    } else {
        "chapters"
    };
    let mut lines = vec![format!("{} {unit}", chapters.len())];
    for c in chapters {
        lines.push(format!(
            "{}  {}/{}",
            c.path, c.report.completed, c.report.total
        ));
        for check in c.report.checks {
            for finding in check.findings {
                lines.push(format!("  {:?}: {}", finding.field, finding.message));
            }
        }
    }
    print_output(&lines.join("\n"))
}
