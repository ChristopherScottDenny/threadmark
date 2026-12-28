use super::{vault_io, vaults, VaultState};
use std::{fs, io::Write, path::Path};

#[derive(serde::Serialize)]
pub(super) struct SheetTemplate {
    default_body: &'static str,
    custom_body: Option<String>,
}

fn read(root: &Path, kind: &str) -> Result<SheetTemplate, String> {
    let default_body = match kind {
        "person" => include_str!("../templates/person.md"),
        "place" => include_str!("../templates/place.md"),
        "object" => include_str!("../templates/object.md"),
        _ => return Err("Unknown sheet type".into()),
    };
    vaults::validate(root)?;
    let dir = root.join(".threadmark/templates");
    let path = dir.join(format!("{kind}.md"));
    if dir.is_symlink() || path.is_symlink() {
        return Err("Cannot use linked template paths".into());
    }
    let custom_body = if path.try_exists().map_err(|e| e.to_string())? {
        if !path.is_file() || path.canonicalize().as_ref().ok() != Some(&path) {
            return Err("Expected a regular Markdown template file".into());
        }
        Some(fs::read_to_string(path).map_err(|e| format!("Cannot read {kind} template: {e}"))?)
    } else {
        None
    };
    Ok(SheetTemplate {
        default_body,
        custom_body,
    })
}

pub(super) fn render(root: &Path, kind: &str, name: &str) -> Result<String, String> {
    let template = read(root, kind)?;
    Ok(template
        .custom_body
        .as_deref()
        .unwrap_or(template.default_body)
        .trim_start_matches('\u{feff}')
        .replace("{{name}}", name))
}

fn save(
    root: &Path,
    kind: &str,
    body: String,
    expected: Option<String>,
) -> Result<SheetTemplate, String> {
    let template = read(root, kind)?;
    if template.custom_body != expected {
        return Err(
            "The template changed on disk. Copy your changes and reopen the editor.".into(),
        );
    }
    let dir = root.join(".threadmark/templates");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{kind}.md"));
    let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    tmp.write_all(body.as_bytes()).map_err(|e| e.to_string())?;
    tmp.as_file().sync_all().map_err(|e| e.to_string())?;
    if expected.is_some() {
        if read(root, kind)?.custom_body != expected {
            return Err("Template changed while saving. Reopen the editor.".into());
        }
        tmp.persist(path).map_err(|e| e.to_string())?;
    } else {
        tmp.persist_noclobber(path).map_err(|e| e.to_string())?;
    }
    Ok(SheetTemplate {
        custom_body: Some(body),
        ..template
    })
}

#[tauri::command]
pub(super) async fn sheet_template(
    state: tauri::State<'_, VaultState>,
    kind: String,
) -> Result<SheetTemplate, String> {
    vault_io(&state, move |state| {
        let guard = state.lock().map_err(|_| "Vault unavailable")?;
        read(&guard.as_ref().ok_or("Open a vault first")?.root, &kind)
    })
    .await
}

#[tauri::command]
pub(super) async fn save_sheet_template(
    state: tauri::State<'_, VaultState>,
    kind: String,
    body: String,
    expected: Option<String>,
) -> Result<SheetTemplate, String> {
    vault_io(&state, move |state| {
        let guard = state.lock().map_err(|_| "Vault unavailable")?;
        save(
            &guard.as_ref().ok_or("Open a vault first")?.root,
            &kind,
            body,
            expected,
        )
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overrides_are_per_kind_and_per_vault() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path().canonicalize()?;
        let other = tempfile::tempdir()?;
        assert!(read(&root, "../secret").is_err());
        for (kind, heading) in [
            ("person", "Character arc"),
            ("place", "Landmarks"),
            ("object", "Origin"),
        ] {
            let body = render(&root, kind, "Ada")?;
            assert!(body.starts_with("# Ada\n"));
            assert!(body.contains(heading));
        }
        assert!(!root.join(".threadmark/templates").exists());
        let text = "## {{name}}\n\n[[Home]] of {{name}}".to_string();
        save(&root, "person", text.clone(), None)?;
        assert_eq!(render(&root, "person", "Éva")?, "## Éva\n\n[[Home]] of Éva");
        assert!(render(&root, "place", "Port")?.contains("Landmarks"));
        assert!(render(&other.path().canonicalize()?, "person", "Éva")?.contains("Character arc"));
        assert!(save(&root, "person", String::new(), None).is_err());
        assert_eq!(read(&root, "person")?.custom_body, Some(text.clone()));
        save(&root, "person", String::new(), Some(text))?;
        assert_eq!(render(&root, "person", "Ada")?, "");
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn reject_redirected_templates() -> Result<(), Box<dyn std::error::Error>> {
        use std::os::unix::fs::symlink;
        let tmp = tempfile::tempdir()?;
        let root = tmp.path().canonicalize()?;
        let dir = root.join(".threadmark/templates");
        fs::create_dir_all(&dir)?;
        symlink(root.join("missing"), dir.join("place.md"))?;
        assert!(read(&root, "place").is_err());
        assert!(save(&root, "place", String::new(), None).is_err());
        let other = tempfile::tempdir()?;
        fs::create_dir(other.path().join(".threadmark"))?;
        symlink(&dir, other.path().join(".threadmark/templates"))?;
        assert!(read(&other.path().canonicalize()?, "person").is_err());
        Ok(())
    }
}
