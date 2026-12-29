use super::{
    analysis, read_file, read_vault, vault_io, vaults, VaultFile, VaultSnapshot, VaultState,
};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};
use threadmark_core::{
    normalize::normalize_link,
    parser::{extract_links, extract_wikilinks, story_markers, LinkOrigin},
};

#[derive(Default, serde::Serialize)]
pub(super) struct References {
    prose: usize,
    chapters: usize,
    properties: usize,
    beats: usize,
    scenes: usize,
    sheets: usize,
}

fn keys(file: &VaultFile) -> HashSet<threadmark_core::normalize::LinkKey> {
    analysis::catalog(std::slice::from_ref(file))
        .into_iter()
        .flat_map(|entity| {
            std::iter::once(entity.canonical_name)
                .chain(entity.aliases.into_iter().map(|alias| alias.key))
        })
        .collect()
}

fn selected(vault: &VaultSnapshot, path: &str) -> Result<usize, String> {
    vaults::validate(&vault.root)?;
    let index = vault
        .files
        .iter()
        .position(|f| f.path == path && path.starts_with("StoryBible/"))
        .ok_or("Select an existing Story Bible sheet")?;
    let file = &vault.files[index];
    if file.disk_path.canonicalize().as_ref().ok() != Some(&file.disk_path)
        || fs::read_to_string(&file.disk_path).as_ref().ok() != Some(&file.original)
    {
        return Err("Sheet changed on disk. Reopen it before moving it to Trash.".into());
    }
    Ok(index)
}

fn references(vault: &VaultSnapshot, path: &str) -> Result<References, String> {
    let names = keys(&vault.files[selected(vault, path)?]);
    let matches = |target: &str| names.contains(&normalize_link(target));
    let mut counts = References::default();
    for file in read_vault(&vault.root)?.files {
        if file.path == path {
            continue;
        }
        let chapter = file.path.starts_with("Chapters/");
        let mut found = false;
        for link in extract_links(file.original.trim_start_matches('\u{feff}'))
            .map_err(|e| e.to_string())?
        {
            if !matches(&link.target) {
                continue;
            }
            found = true;
            if !chapter {
                counts.sheets += 1;
            } else if link.origin == LinkOrigin::Body {
                counts.prose += 1;
            } else {
                counts.properties += 1;
            }
        }
        if chapter {
            for (kind, comment) in story_markers(&file.body) {
                if extract_wikilinks(comment).iter().any(|name| matches(name)) {
                    found = true;
                    if kind == "beat" {
                        counts.beats += 1;
                    } else {
                        counts.scenes += 1;
                    }
                }
            }
            counts.chapters += usize::from(found);
        }
    }
    Ok(counts)
}

pub(super) fn trash_root(vault: &VaultSnapshot) -> Result<PathBuf, String> {
    vaults::validate(&vault.root)?;
    let dir = vault.root.join(".threadmark/trash");
    if dir.is_symlink() {
        return Err("Cannot use a linked Trash folder".into());
    }
    Ok(dir)
}

// Each deletion gets a separate directory, so a later sheet can reuse the name.
// Hard-link first to avoid overwriting a destination or losing the only copy.
pub(super) fn move_file(source: &Path, destination: &Path) -> Result<(), String> {
    fs::hard_link(source, destination).map_err(|e| format!("Cannot move sheet: {e}"))?;
    if let Err(error) = fs::remove_file(source) {
        let _ = fs::remove_file(destination);
        return Err(error.to_string());
    }
    Ok(())
}

fn trash(vault: &mut VaultSnapshot, path: &str) -> Result<(), String> {
    let index = selected(vault, path)?;
    let root = trash_root(vault)?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let slot = root.join(uuid::Uuid::new_v4().to_string());
    fs::create_dir(&slot).map_err(|e| e.to_string())?;
    let file = &vault.files[index];
    let relative = file
        .disk_path
        .strip_prefix(vault.root.join("StoryBible"))
        .map_err(|e| e.to_string())?;
    let destination = slot.join(relative);
    fs::create_dir(destination.parent().ok_or("Invalid sheet path")?).map_err(|e| e.to_string())?;
    move_file(&file.disk_path, &destination)?;
    vault.files.remove(index);
    vault.resume_index = None;
    Ok(())
}

#[derive(serde::Serialize)]
pub(super) struct TrashedSheet {
    id: String,
    path: String,
    name: String,
    deleted_at: u64,
    #[serde(skip)]
    source: PathBuf,
}

fn list(vault: &VaultSnapshot) -> Result<Vec<TrashedSheet>, String> {
    let root = trash_root(vault)?;
    let mut items = vec![];
    if !root.try_exists().map_err(|e| e.to_string())? {
        return Ok(items);
    }
    for entry in fs::read_dir(root).map_err(|e| e.to_string())? {
        let slot = entry.map_err(|e| e.to_string())?;
        let id = slot.file_name().to_string_lossy().into_owned();
        if !slot.file_type().map_err(|e| e.to_string())?.is_dir()
            || uuid::Uuid::parse_str(&id).is_err()
        {
            continue;
        }
        let deleted_at = slot
            .metadata()
            .map_err(|e| e.to_string())?
            .modified()
            .map_err(|e| e.to_string())?
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        for kind in ["Characters", "Places", "Items"] {
            let dir = slot.path().join(kind);
            if dir.is_symlink() || !dir.is_dir() {
                continue;
            }
            for file in fs::read_dir(dir).map_err(|e| e.to_string())? {
                let file = file.map_err(|e| e.to_string())?;
                let source = file.path();
                if !file.file_type().map_err(|e| e.to_string())?.is_file()
                    || !source
                        .extension()
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
                {
                    continue;
                }
                let filename = file
                    .file_name()
                    .into_string()
                    .map_err(|_| "Invalid filename in Trash")?;
                let path = format!("StoryBible/{kind}/{filename}");
                let sheet = read_file(source.clone(), path.clone())?;
                // A permanent deletion must refer to the version shown in the dialog.
                let digest = Sha256::digest(sheet.original.as_bytes());
                items.push(TrashedSheet {
                    id: format!("{id}/{kind}/{filename}/{digest:x}"),
                    deleted_at,
                    path,
                    name: sheet.navigation.title.unwrap_or(filename),
                    source,
                });
            }
        }
    }
    items.sort_by_key(|item| std::cmp::Reverse(item.deleted_at));
    Ok(items)
}

// Only operate on files discovered in this vault. Never join an IPC argument to a path.
fn recover(vault: &mut VaultSnapshot, id: &str, permanent: bool) -> Result<(), String> {
    let item = list(vault)?
        .into_iter()
        .find(|item| item.id == id)
        .ok_or("Sheet changed or no longer in Trash. Reopen Trash to refresh.")?;
    if permanent {
        fs::remove_file(&item.source).map_err(|e| e.to_string())?;
    } else {
        let mut sheet = read_file(item.source.clone(), item.path.clone())?;
        let names = keys(&sheet);
        if read_vault(&vault.root)?
            .files
            .iter()
            .chain(&vault.files)
            .any(|other| {
                other.path == item.path
                    || (other.path.starts_with("StoryBible/") && !names.is_disjoint(&keys(other)))
            })
        {
            return Err("Another sheet uses this filename, name or alias. Resolve the conflict before restoring.".into());
        }
        sheet.disk_path = vault.root.join(&item.path);
        fs::create_dir_all(sheet.disk_path.parent().ok_or("Invalid sheet path")?)
            .map_err(|e| e.to_string())?;
        move_file(&item.source, &sheet.disk_path)?;
        vault.files.push(sheet);
    }
    if let Some(dir) = item.source.parent() {
        let _ = fs::remove_dir(dir);
        if let Some(slot) = dir.parent() {
            let _ = fs::remove_dir(slot);
        }
    }
    Ok(())
}

pub(super) async fn with_vault<T: Send + 'static>(
    state: &VaultState,
    task: impl FnOnce(&mut VaultSnapshot) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    vault_io(state, move |state| {
        let mut guard = state.lock().map_err(|_| "Vault unavailable")?;
        task(guard.as_mut().ok_or("Open a vault first")?)
    })
    .await
}

#[tauri::command]
pub(super) async fn sheet_references(
    state: tauri::State<'_, VaultState>,
    path: String,
) -> Result<References, String> {
    with_vault(&state, move |vault| references(vault, &path)).await
}
#[tauri::command]
pub(super) async fn trash_sheet(
    state: tauri::State<'_, VaultState>,
    path: String,
) -> Result<(), String> {
    with_vault(&state, move |vault| trash(vault, &path)).await
}
#[tauri::command]
pub(super) async fn list_sheet_trash(
    state: tauri::State<'_, VaultState>,
) -> Result<Vec<TrashedSheet>, String> {
    with_vault(&state, |vault| list(vault)).await
}
#[tauri::command]
pub(super) async fn restore_sheet(
    state: tauri::State<'_, VaultState>,
    id: String,
) -> Result<VaultFile, String> {
    with_vault(&state, move |vault| {
        recover(vault, &id, false)?;
        vault
            .files
            .last()
            .cloned()
            .ok_or_else(|| "Restore failed".into())
    })
    .await
}
#[tauri::command]
pub(super) async fn purge_sheet(
    state: tauri::State<'_, VaultState>,
    id: String,
) -> Result<(), String> {
    with_vault(&state, move |vault| recover(vault, &id, true)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changed_files_and_alias_conflicts_remain_safe() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let mut vault = super::super::create_vault(tmp.path())?;
        let path = "StoryBible/Places/Harbor.md";
        fs::write(vault.root.join(path), "---\naliases: [Port]\n---\nHarbor")?;
        vault = read_vault(&vault.root)?;
        fs::write(vault.root.join(path), "Changed")?;
        assert!(trash(&mut vault, path).is_err());
        fs::write(vault.root.join(path), "---\naliases: [Port]\n---\nHarbor")?;
        trash(&mut vault, path)?;
        let item = list(&vault)?.remove(0);
        fs::write(vault.root.join("StoryBible/Places/Port.md"), "New place")?;
        assert!(recover(&mut vault, &item.id, false).is_err());
        fs::write(&item.source, "Edited in trash")?;
        assert!(recover(&mut vault, &item.id, true).is_err());
        assert!(item.source.exists());
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn linked_trash_is_rejected() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let outside = tempfile::tempdir()?;
        let vault = super::super::create_vault(tmp.path())?;
        std::os::unix::fs::symlink(outside.path(), vault.root.join(".threadmark/trash"))?;
        assert!(list(&vault).is_err());
        Ok(())
    }

    #[test]
    fn preserves_links_and_restores_exact_bytes() -> Result<(), String> {
        let tmp = tempfile::tempdir().map_err(|e| e.to_string())?;
        let mut vault = super::super::create_vault(tmp.path())?;
        let path = "StoryBible/Characters/Adrian.md";
        let body = "---\ntitle: Adrian Voss\naliases: [Adrian]\n---\nBackstory.\n";
        let chapter = "---\npov: '[[Adrian]]'\n---\n[[Adrian Voss|A]] and [[Adrian#bio]]. `[[Adrian]]`\n\n<!-- beat:\nlabel: Find [[Adrian]]\n-->\n\n<!-- scene: POV: [[Adrian]] -->\n";
        fs::write(vault.root.join(path), body).map_err(|e| e.to_string())?;
        fs::write(vault.root.join("Chapters/test.md"), chapter).map_err(|e| e.to_string())?;
        vault = read_vault(&vault.root)?;
        let r = references(&vault, path)?;
        assert_eq!(
            (r.prose, r.chapters, r.properties, r.beats, r.scenes),
            (2, 1, 1, 1, 1)
        );
        assert!(trash(&mut vault, "Chapters/test.md").is_err());
        trash(&mut vault, path)?;
        assert!(!vault.root.join(path).exists());
        vault = read_vault(&vault.root)?;
        let id = list(&vault)?[0].id.clone();
        assert!(recover(&mut vault, "../config.json", true).is_err());
        fs::write(vault.root.join(path), "Replacement").map_err(|e| e.to_string())?;
        assert!(recover(&mut vault, &id, false).is_err());
        fs::remove_file(vault.root.join(path)).map_err(|e| e.to_string())?;
        recover(&mut vault, &id, false)?;
        assert_eq!(
            fs::read_to_string(vault.root.join(path)).map_err(|e| e.to_string())?,
            body
        );
        assert_eq!(
            fs::read_to_string(vault.root.join("Chapters/test.md")).map_err(|e| e.to_string())?,
            chapter
        );
        trash(&mut vault, path)?;
        recover(&mut vault, &list(&read_vault(tmp.path())?)?[0].id, true)?;
        assert!(list(&vault)?.is_empty());
        Ok(())
    }
}
