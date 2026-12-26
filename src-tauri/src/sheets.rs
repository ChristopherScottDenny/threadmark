use super::{analysis, read_file, read_vault, vault_io, VaultFile, VaultSnapshot, VaultState};
use std::{fs, io::Write};
use threadmark_core::normalize::normalize_link;

#[tauri::command]
pub(super) async fn create_sheet(
    state: tauri::State<'_, VaultState>,
    name: String,
    kind: String,
) -> Result<VaultFile, String> {
    vault_io(&state, move |state| {
        let mut guard = state.lock().map_err(|_| "Vault unavailable")?;
        append(
            guard.as_mut().ok_or("Open a vault first")?,
            name.trim(),
            &kind,
        )
    })
    .await
}

fn append(vault: &mut VaultSnapshot, name: &str, kind: &str) -> Result<VaultFile, String> {
    let folder = match kind {
        "person" => "Characters",
        "place" => "Places",
        _ => return Err("Choose a character or place".into()),
    };
    if name.is_empty()
        || name.len() > 200
        || name.starts_with('.')
        || name.ends_with('.')
        || name
            .chars()
            .any(|c| c.is_control() || r#"/\:*?"<>|[]"#.contains(c) || c == '#')
    {
        return Err("Choose a name that can be used as a filename and wikilink".into());
    }
    super::vaults::validate(&vault.root)?;
    let disk = read_vault(&vault.root)?;
    let key = normalize_link(name);
    if analysis::catalog(&disk.files)
        .iter()
        .any(|e| e.canonical_name == key || e.aliases.iter().any(|a| a.key == key))
    {
        return Err("A sheet already uses this name or alias".into());
    }
    let path = format!("StoryBible/{folder}/{name}.md");
    let dir = vault.root.join("StoryBible").join(folder);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let title = serde_json::to_string(name).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    writeln!(tmp, "---\ntitle: {title}\ntype: {kind}\n---").map_err(|e| e.to_string())?;
    let destination = vault.root.join(&path);
    tmp.persist_noclobber(&destination)
        .map_err(|e| e.to_string())?;
    let file = read_file(destination, path)?;
    vault.files.push(file.clone());
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sheets_preserve_titles_and_never_replace_files() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        fs::create_dir(tmp.path().join("Chapters"))?;
        let mut vault = read_vault(tmp.path())?;
        let place = append(&mut vault, "São Paulo", "place")?;
        assert_eq!(place.navigation.title.as_deref(), Some("São Paulo"));
        assert_eq!(place.path, "StoryBible/Places/São Paulo.md");
        assert!(append(&mut vault, "são paulo", "person").is_err());
        assert!(append(&mut vault, "../escape", "place").is_err());
        assert!(append(&mut vault, "Mira", "other").is_err());
        let person = append(&mut vault, "Mira", "person")?;
        fs::write(
            &person.disk_path,
            "---\ntitle: Mary\naliases: [M]\n---\nNotes",
        )?;
        assert!(append(&mut vault, "M", "person").is_err());
        assert!(append(&mut vault, "Mira", "person").is_err());
        assert!(fs::read_to_string(person.disk_path)?.ends_with("Notes"));
        assert_eq!(vault.files.len(), 2);
        Ok(())
    }
}
