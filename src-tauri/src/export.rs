//! Desktop-only file selection and atomic delivery of compiled manuscripts.
use crate::{externally_changed, vault_io, vaults, VaultState};
use rfd::{AsyncFileDialog, AsyncMessageDialog, MessageButtons, MessageDialogResult};
use serde::Deserialize;
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use threadmark_core::{
    export::{compile, docx, epub, pdf, Source},
    goals::book,
};

#[derive(Deserialize)]
pub(super) struct ExportRequest {
    chapters: Vec<Chapter>,
    entire: bool,
    #[serde(flatten)]
    output: Output,
}

#[derive(Deserialize)]
#[serde(tag = "format", rename_all = "lowercase")]
enum Output {
    Docx {
        preset: Preset,
        title_page: bool,
        scene_separator: Option<String>,
    },
    Pdf,
    Epub,
}

impl Output {
    fn file_type(&self) -> (&'static str, &'static str) {
        match self {
            Self::Docx { .. } => ("Word document", "docx"),
            Self::Pdf => ("PDF", "pdf"),
            Self::Epub => ("EPUB", "epub"),
        }
    }
}

#[derive(Deserialize)]
struct Chapter {
    path: String,
    body: Option<String>,
    frontmatter: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Preset {
    StandardManuscript,
    ReadingCopy,
}

fn manuscript(
    state: &VaultState,
    request: &ExportRequest,
) -> Result<threadmark_core::export::Manuscript, String> {
    let (name, root, files) = {
        let guard = state.lock().map_err(|_| "Vault unavailable")?;
        let vault = guard.as_ref().ok_or("Open a vault first.")?;
        let files = vault
            .files
            .iter()
            .filter(|f| f.path.starts_with("Chapters/"))
            .map(|f| (f.path.clone(), f.clone()))
            .collect::<HashMap<_, _>>();
        (vault.name.clone(), vault.root.clone(), files)
    };
    vaults::validate(&root)?;
    let changed = "Chapters changed on disk. Reopen the vault before exporting.";
    if request.entire {
        let mut count = 0;
        for item in fs::read_dir(root.join("Chapters")).map_err(|e| e.to_string())? {
            let entry = item.map_err(|e| e.to_string())?;
            if entry.file_type().map_err(|e| e.to_string())?.is_file()
                && entry
                    .path()
                    .extension()
                    .is_some_and(|s| s.eq_ignore_ascii_case("md"))
            {
                count += 1;
                if !files.contains_key(&format!("Chapters/{}", entry.file_name().to_string_lossy()))
                {
                    return Err(changed.into());
                }
            }
        }
        if count != request.chapters.len() {
            return Err(changed.into());
        }
    }
    let mut texts = Vec::new();
    for draft in &request.chapters {
        let file = files.get(&draft.path).ok_or(changed)?;
        if externally_changed(file)? {
            return Err(format!(
                "{} changed on disk. Copy unsaved edits before reopening.",
                draft.path
            ));
        }
        let body = draft.body.as_deref().unwrap_or(&file.body);
        let text = if let Some(yaml) = &draft.frontmatter {
            format!("---\n{}\n---\n{body}", yaml.trim_end_matches('\n'))
        } else {
            // Preserve the original YAML boundary, including empty frontmatter.
            let header = &file.original[..file.original.len() - file.body.len()];
            format!("{}{body}", header.trim_start_matches('\u{feff}'))
        };
        texts.push(text);
    }
    let sources = request
        .chapters
        .iter()
        .zip(&texts)
        .map(|(c, text)| Source {
            path: &c.path,
            markdown: text,
        })
        .collect::<Vec<_>>();
    let book = book::load(&root).map_err(|e| e.to_string())?;
    compile(&name, Some(&book), &sources, None).map_err(|e| e.to_string())
}

fn render(state: &VaultState, request: ExportRequest) -> Result<Vec<u8>, String> {
    let manuscript = manuscript(state, &request)?;
    match request.output {
        Output::Pdf => pdf::render(&manuscript),
        Output::Epub => epub::render(&manuscript),
        Output::Docx {
            preset,
            title_page,
            scene_separator,
        } => docx::render_with_options(
            &manuscript,
            &docx::Options {
                preset: match preset {
                    Preset::StandardManuscript => docx::Preset::StandardManuscript,
                    Preset::ReadingCopy => docx::Preset::ReadingCopy,
                },
                title_page,
                scene_separator,
            },
        ),
    }
    .map_err(|e| e.to_string())
}

fn destination(mut path: PathBuf, extension: &str) -> Result<PathBuf, String> {
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case(extension))
    {
        let mut name = path.file_name().ok_or("Choose a filename.")?.to_owned();
        name.push(".");
        name.push(extension);
        path.set_file_name(name);
    }
    if path.is_symlink() || path.try_exists().map_err(|e| e.to_string())? && !path.is_file() {
        return Err(format!(
            "Choose a regular .{extension} file, outside any linked destination."
        ));
    }
    Ok(path)
}

fn write(path: &Path, bytes: &[u8], replace: bool) -> std::io::Result<()> {
    if replace
        && fs::symlink_metadata(path).is_ok_and(|m| !m.is_file() || m.permissions().readonly())
    {
        return Err(std::io::ErrorKind::PermissionDenied.into());
    }
    let mut temp =
        tempfile::NamedTempFile::new_in(path.parent().ok_or(std::io::ErrorKind::InvalidInput)?)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    if replace {
        temp.persist(path)?;
    } else {
        temp.persist_noclobber(path)?;
    }
    Ok(())
}

#[tauri::command]
pub(super) async fn export_manuscript(
    state: tauri::State<'_, VaultState>,
    request: ExportRequest,
) -> Result<Option<String>, String> {
    let (label, extension) = request.output.file_type();
    save(
        &state,
        request,
        async |name| {
            AsyncFileDialog::new()
                .set_title("Export manuscript")
                .add_filter(label, &[extension])
                .set_file_name(name)
                .save_file()
                .await
                .map(|handle| handle.path().to_owned())
        },
        async |path| {
            AsyncMessageDialog::new()
                .set_title(format!("Replace {label}?"))
                .set_description(format!(
                    "Replace {}? The existing document will be overwritten.",
                    path.display()
                ))
                .set_buttons(MessageButtons::YesNo)
                .show()
                .await
                == MessageDialogResult::Yes
        },
    )
    .await
}

async fn save(
    state: &VaultState,
    request: ExportRequest,
    choose: impl AsyncFnOnce(String) -> Option<PathBuf>,
    confirm: impl AsyncFnOnce(&Path) -> bool,
) -> Result<Option<String>, String> {
    let name = vault_io(state, |state| {
        let guard = state.lock().map_err(|_| "Vault unavailable")?;
        let vault = guard.as_ref().ok_or("Open a vault first.")?;
        vaults::validate(&vault.root)?;
        let book = book::load(&vault.root).map_err(|e| e.to_string())?;
        let title = book
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&vault.name);
        Ok(title.replace(|c: char| c.is_control() || r#"<>:"/\|?*"#.contains(c), "_"))
    })
    .await?;
    let (_, extension) = request.output.file_type();
    let Some(selected) = choose(format!("{name}.{extension}")).await else {
        return Ok(None);
    };
    let (path, replace) = vault_io(state, move |_| {
        let path = destination(selected, extension)?;
        let replace = path.try_exists().map_err(|e| e.to_string())?;
        Ok((path, replace))
    })
    .await?;
    if replace && !confirm(&path).await {
        return Ok(None);
    }
    vault_io(state, move |state| {
        let bytes = render(state, request)?;
        write(&path, &bytes, replace).map_err(|e| {
            format!(
                "Could not save {}. Choose a writable location and retry. {e}",
                path.display()
            )
        })?;
        Ok(Some(path.display().to_string()))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_uses_live_inputs_without_saving_and_rejects_stale_files(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path();
        fs::create_dir(root.join("Chapters"))?;
        let path = root.join("Chapters/one.md");
        fs::write(&path, "Original")?;
        fs::write(root.join("book.yaml"), "title: Test novel")?;
        let state = VaultState::default();
        *state.lock().expect("vault") = Some(crate::read_vault(root)?);
        let mut request: ExportRequest = serde_json::from_value(serde_json::json!({
            "chapters":[{"path":"Chapters/one.md","body":"Edited prose","frontmatter":"title: Unsaved"}],
            "entire":true,"format":"docx","preset":"reading_copy","title_page":true,"scene_separator":"***"
        }))?;
        let book = manuscript(&state, &request)?;
        assert_eq!(book.title, "Test novel");
        assert_eq!(book.chapters[0].title, "Unsaved");
        let expected = compile(
            "Test novel",
            None,
            &[Source {
                path: "Chapters/one.md",
                markdown: "Edited prose",
            }],
            None,
        )?;
        assert_eq!(book.chapters[0].body, expected.chapters[0].body);
        assert_eq!(fs::read_to_string(&path)?, "Original");
        fs::write(root.join("Chapters/new.md"), "Added outside the editor")?;
        assert!(manuscript(&state, &request).is_err());
        request.entire = false;
        assert!(manuscript(&state, &request).is_ok());
        fs::write(&path, "External change")?;
        assert!(render(&state, request).is_err());
        assert_eq!(fs::read_to_string(path)?, "External change");
        Ok(())
    }

    #[test]
    fn protects_sources_and_never_clobbers_unconfirmed_files(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let source = tmp.path().join("chapter.md");
        fs::write(&source, "Chapter")?;
        let path = destination(source.clone(), "docx")?;
        assert_eq!(path, tmp.path().join("chapter.md.docx"));
        write(&path, b"original", false)?;
        assert!(write(&path, b"replacement", false).is_err());
        assert_eq!(fs::read(&path)?, b"original");
        assert_eq!(fs::read_dir(tmp.path())?.count(), 2);
        write(&path, b"replacement", true)?;
        assert_eq!(fs::read(&path)?, b"replacement");
        assert_eq!(fs::read_to_string(&source)?, "Chapter");
        assert!(write(&tmp.path().join("missing/out.docx"), b"data", false).is_err());
        #[cfg(unix)]
        {
            let link = tmp.path().join("link.docx");
            std::os::unix::fs::symlink(source, &link)?;
            assert!(destination(link, "docx").is_err());
        }
        Ok(())
    }

    #[test]
    fn saves_pdf_and_epub_from_live_chapters() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path();
        fs::create_dir(root.join("Chapters"))?;
        let chapter = root.join("Chapters/one.md");
        fs::write(&chapter, "Original")?;
        fs::write(root.join("book.yaml"), "title: Dawn")?;
        let state = VaultState::default();
        *state.lock().expect("vault") = Some(crate::read_vault(root)?);
        for (format, signature) in [("pdf", b"%PDF-".as_slice()), ("epub", b"PK".as_slice())] {
            let request = serde_json::from_value(serde_json::json!({
                "chapters":[{"path":"Chapters/one.md","body":"Edited prose","frontmatter":null}],
                "entire":false,"format":format
            }))?;
            let output = root.join(format!("Novel.{format}"));
            let result = tauri::async_runtime::block_on(save(
                &state,
                request,
                async |suggestion| {
                    assert_eq!(suggestion, format!("Dawn.{format}"));
                    Some(root.join("Novel"))
                },
                async |_| panic!("new file"),
            ))?;
            assert_eq!(result, Some(output.display().to_string()));
            assert!(fs::read(output)?.starts_with(signature));
            assert_eq!(fs::read_to_string(&chapter)?, "Original");
        }
        Ok(())
    }

    #[test]
    fn save_dialog_decisions_and_retry() -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempfile::tempdir()?;
        let root = dir.path();
        fs::create_dir(root.join("Chapters"))?;
        let chapter = root.join("Chapters/one.md");
        fs::write(&chapter, "Original")?;
        fs::write(root.join("book.yaml"), "title: 'North / South'")?;
        let state = VaultState::default();
        *state.lock().expect("vault") = Some(crate::read_vault(root)?);
        let request = || ExportRequest {
            chapters: vec![Chapter {
                path: "Chapters/one.md".into(),
                body: Some("Live edit".into()),
                frontmatter: None,
            }],
            entire: true,
            output: Output::Docx {
                preset: Preset::StandardManuscript,
                title_page: false,
                scene_separator: None,
            },
        };
        let output = root.join("Novel.docx");
        let run = |selected: Option<PathBuf>, decision: Option<bool>| {
            tauri::async_runtime::block_on(save(
                &state,
                request(),
                async |suggestion| {
                    assert_eq!(suggestion, "North _ South.docx");
                    selected
                },
                async |file| {
                    assert_eq!(file, output);
                    decision.expect("only confirm existing documents")
                },
            ))
        };
        assert_eq!(run(None, None)?, None);
        assert!(!output.exists());
        assert!(run(Some(root.join("missing/Novel")), None)
            .unwrap_err()
            .contains("writable"));
        assert_eq!(
            run(Some(root.join("Novel")), None)?,
            Some(output.display().to_string())
        );
        assert!(fs::read(&output)?.starts_with(b"PK"));
        fs::write(&output, "Previous")?;
        assert_eq!(run(Some(output.clone()), Some(false))?, None);
        assert_eq!(fs::read_to_string(&output)?, "Previous");
        assert!(run(Some(output.clone()), Some(true))?.is_some());
        assert!(fs::read(&output)?.starts_with(b"PK"));
        assert_eq!(fs::read_to_string(chapter)?, "Original");
        Ok(())
    }
}
