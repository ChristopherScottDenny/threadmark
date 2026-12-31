use super::{
    read_file, read_vault,
    trash::{move_file, trash_root, with_vault},
    vaults, VaultSnapshot, VaultState,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use uuid::Uuid;

#[derive(Deserialize)]
pub(super) struct Position {
    index: usize,
    frontmatter: String,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub(super) enum Change {
    Append {
        title: Option<String>,
        positions: Vec<Position>,
    },
    Insert {
        frontmatter: String,
        body: String,
        positions: Vec<Position>,
    },
    DeleteChapter {
        index: usize,
    },
    DeleteScene {
        index: usize,
        scene: usize,
        title: String,
        fragment: String,
        remaining: String,
    },
    Restore {
        id: String,
        body: Option<String>,
    },
}

#[derive(Serialize, Deserialize)]
struct Record {
    path: String,
    title: String,
    chapter_id: Option<String>,
    scene: Option<usize>,
    after: Option<String>,
    deleted_at: u64,
}

#[derive(Serialize)]
pub(super) struct Removed {
    id: String,
    #[serde(flatten)]
    record: Record,
    fragment: Option<String>,
    #[serde(skip)]
    dir: PathBuf,
}

fn hash(text: &str) -> String {
    format!("{:x}", Sha256::digest(text.as_bytes()))
}

fn verify(vault: &VaultSnapshot, index: usize) -> Result<(), String> {
    vaults::validate(&vault.root)?;
    let file = vault
        .files
        .get(index)
        .filter(|file| file.path.starts_with("Chapters/"))
        .ok_or("Select an existing chapter")?;
    if file.disk_path.canonicalize().as_ref().ok() != Some(&file.disk_path)
        || fs::read_to_string(&file.disk_path).as_ref().ok() != Some(&file.original)
    {
        return Err("Chapter changed on disk. Reopen it before continuing.".into());
    }
    Ok(())
}

fn write_new(path: &Path, text: &str) -> Result<(), String> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().ok_or("Missing parent")?)
        .map_err(|e| e.to_string())?;
    tmp.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    tmp.as_file().sync_all().map_err(|e| e.to_string())?;
    tmp.persist_noclobber(path).map_err(|e| e.to_string())?;
    Ok(())
}

// Startup, the palette, triple Enter and Explorer all append through here.
pub(super) fn append(
    vault: &mut VaultSnapshot,
    title: Option<String>,
    positions: Vec<Position>,
) -> Result<(), String> {
    vaults::validate(&vault.root)?;
    let disk = read_vault(&vault.root)?;
    let reserved = list(vault)?;
    let files = disk.files.iter().chain(&vault.files);
    let mut number = files
        .clone()
        .filter(|f| f.path.starts_with("Chapters/"))
        .filter_map(|f| f.navigation.position)
        .max()
        .unwrap_or(0)
        .max(0);
    for update in &positions {
        let candidate = format!("---\n{}\n---\n", update.frontmatter.trim_end());
        let nav = super::navigation_document(&candidate)
            .map_err(|e| e.to_string())?
            .0;
        number = number.max(nav.position.ok_or("Missing chapter position")?);
    }
    // Keep the last chapter's position available even for UUID filenames.
    for entry in reserved.iter().filter(|entry| entry.record.scene.is_none()) {
        let removed = read_file(entry.dir.join("chapter.md"), entry.record.path.clone())?;
        number = number.max(removed.navigation.position.unwrap_or(0));
    }
    let name = loop {
        number = number
            .checked_add(1)
            .filter(|n| *n <= 9_007_199_254_740_991)
            .ok_or("No available chapter position.")?;
        let stem = format!("chapter-{number:03}");
        let path = format!("Chapters/{stem}.md");
        if !files
            .clone()
            .any(|f| f.path == path || f.navigation.id.as_deref() == Some(&stem))
            && !reserved.iter().any(|e| {
                e.record.scene.is_none()
                    && (e.record.path == path || e.record.chapter_id.as_deref() == Some(&stem))
            })
            && !vault.root.join(&path).exists()
        {
            break format!("{stem}.md");
        }
    };
    let title = match title {
        Some(text) if text.trim().is_empty() => return Err("Enter a chapter title.".into()),
        Some(text) => serde_json::to_string(text.trim()).map_err(|e| e.to_string())?,
        None => format!("Chapter {number}"),
    };
    let frontmatter = format!(
        "id: {}\ntitle: {title}\nposition: {number}\nstatus: draft\n",
        Uuid::new_v4()
    );
    insert_named(vault, frontmatter, String::new(), positions, name, disk)
}

fn insert(
    vault: &mut VaultSnapshot,
    frontmatter: String,
    body: String,
    positions: Vec<Position>,
) -> Result<(), String> {
    let disk = read_vault(&vault.root)?;
    insert_named(
        vault,
        frontmatter,
        body,
        positions,
        format!("chapter-{}.md", Uuid::new_v4()),
        disk,
    )
}

fn insert_named(
    vault: &mut VaultSnapshot,
    frontmatter: String,
    body: String,
    positions: Vec<Position>,
    name: String,
    disk: VaultSnapshot,
) -> Result<(), String> {
    let dir = vault.root.join("Chapters");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let newline = if frontmatter.ends_with('\n') {
        ""
    } else {
        "\n"
    };
    let text = format!("---\n{frontmatter}{newline}---\n{body}");
    let (nav, parsed, _) = super::navigation_document(&text).map_err(|e| e.to_string())?;
    if parsed != body
        || nav.id.is_none()
        || disk
            .files
            .iter()
            .chain(&vault.files)
            .any(|f| f.navigation.id == nav.id)
    {
        return Err("Invalid chapter or duplicate chapter ID".into());
    }
    threadmark_core::parser::parse_chapter_frontmatter(&text).map_err(|e| e.to_string())?;
    let path = dir.join(&name);
    let mut seen = std::collections::HashSet::new();
    for update in &positions {
        verify(vault, update.index)?;
        if !seen.insert(update.index) {
            return Err("Duplicate chapter position update".into());
        }
        let candidate = format!("---\n{}\n---\n", update.frontmatter.trim_end());
        let updated = super::navigation_document(&candidate)
            .map_err(|e| e.to_string())?
            .0;
        let original = &vault.files[update.index].navigation;
        if updated.id != original.id
            || updated.title != original.title
            || updated.position.is_none()
        {
            return Err("Chapter identity or title changed while updating positions".into());
        }
        threadmark_core::parser::parse_chapter_frontmatter(&candidate)
            .map_err(|e| e.to_string())?;
    }
    write_new(&path, &text)?;
    let created = read_file(path.clone(), format!("Chapters/{name}"))?;
    // Positions are changed only when the insertion has no free slot.
    let mut changed: Vec<(usize, super::VaultFile)> = vec![];
    for update in positions {
        let file = &mut vault.files[update.index];
        let old = file.clone();
        if let Err(reason) = file.write_document(&old.body, Some(&update.frontmatter)) {
            let mut failed = false;
            for (i, prior) in changed.into_iter().rev() {
                let current = &mut vault.files[i];
                if fs::read_to_string(&current.disk_path).ok().as_ref() != Some(&current.original)
                    || rollback(&prior).is_err()
                {
                    failed = true;
                } else {
                    *current = prior;
                }
            }
            if failed || fs::remove_file(&path).is_err() {
                return Err(format!(
                    "{reason} Reopen the vault to review chapter positions."
                ));
            }
            return Err(reason);
        }
        changed.push((update.index, old));
    }
    vault.files.push(created);
    Ok(())
}

fn remove(
    vault: &mut VaultSnapshot,
    index: usize,
    scene: Option<(usize, String, String, String)>,
) -> Result<(), String> {
    verify(vault, index)?;
    let file = &vault.files[index];
    let root = trash_root(vault)?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let dir = root.join(Uuid::new_v4().to_string());
    fs::create_dir(&dir).map_err(|e| e.to_string())?;
    let mut record = Record {
        path: file.path.clone(),
        title: file
            .navigation
            .title
            .clone()
            .unwrap_or_else(|| file.path.clone()),
        chapter_id: file.navigation.id.clone(),
        scene: None,
        after: None,
        deleted_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs(),
    };
    if let Some((number, title, fragment, remaining)) = &scene {
        record.scene = Some(*number);
        record.title = title.clone();
        record.after = Some(hash(&remaining.replace("\r\n", "\n")));
        // Keep a recovery revision of just the affected chapter, even outside Git.
        write_new(&dir.join("before.md"), &file.original)?;
        write_new(&dir.join("scene.md"), fragment)?;
    }
    write_new(
        &dir.join("manuscript.json"),
        &serde_json::to_string(&record).map_err(|e| e.to_string())?,
    )?;
    if let Some((_, _, _, remaining)) = scene {
        if let Err(reason) = vault.files[index].save(&remaining) {
            let _ = fs::remove_file(dir.join("manuscript.json"));
            return Err(reason);
        }
    } else {
        move_file(&file.disk_path, &dir.join("chapter.md"))?;
        vault.files.remove(index);
        vault.resume_index = None;
    }
    Ok(())
}

fn list(vault: &VaultSnapshot) -> Result<Vec<Removed>, String> {
    let root = trash_root(vault)?;
    let mut entries = vec![];
    if !root.try_exists().map_err(|e| e.to_string())? {
        return Ok(entries);
    }
    for slot in fs::read_dir(root).map_err(|e| e.to_string())? {
        let slot = slot.map_err(|e| e.to_string())?;
        let dir = slot.path();
        let key = slot.file_name().to_string_lossy().into_owned();
        if !slot.file_type().map_err(|e| e.to_string())?.is_dir() || Uuid::parse_str(&key).is_err()
        {
            continue;
        }
        let info = dir.join("manuscript.json");
        if !info.symlink_metadata().is_ok_and(|m| m.is_file()) {
            continue;
        }
        let json = fs::read_to_string(info).map_err(|e| e.to_string())?;
        let record: Record = serde_json::from_str(&json).map_err(|e| e.to_string())?;
        let data = dir.join(if record.scene.is_some() {
            "scene.md"
        } else {
            "chapter.md"
        });
        if !data.symlink_metadata().is_ok_and(|m| m.is_file()) {
            continue;
        }
        let content = fs::read_to_string(data).map_err(|e| e.to_string())?;
        let id = format!("{key}/{}/{}", hash(&json), hash(&content));
        let fragment = record.scene.map(|_| content);
        entries.push(Removed {
            id,
            record,
            dir,
            fragment,
        });
    }
    entries.sort_by_key(|r| std::cmp::Reverse(r.record.deleted_at));
    Ok(entries)
}

fn restore(vault: &mut VaultSnapshot, id: &str, body: Option<String>) -> Result<(), String> {
    let entry = list(vault)?
        .into_iter()
        .find(|e| e.id == id)
        .ok_or("Trash changed. Open it again.")?;
    let record = entry.record;
    let filename = record
        .path
        .strip_prefix("Chapters/")
        .filter(|s| !s.contains(['/', '\\', ':']) && s.to_lowercase().ends_with(".md"))
        .ok_or("Invalid chapter path")?;
    if record.scene.is_some() {
        let index = vault
            .files
            .iter()
            .position(|f| f.path == record.path && f.navigation.id == record.chapter_id)
            .ok_or("Restore the original chapter first.")?;
        verify(vault, index)?;
        let file = &mut vault.files[index];
        let restored = if record.after == Some(hash(&file.body.replace("\r\n", "\n"))) {
            read_file(entry.dir.join("before.md"), record.path)?.body
        } else {
            body.ok_or("Missing scene placement")?
        };
        file.save(&restored)?;
        // Only consume a fragment after the replacement was saved.
        let _ = fs::remove_file(entry.dir.join("manuscript.json"));
        for name in ["before.md", "scene.md"] {
            let _ = fs::remove_file(entry.dir.join(name));
        }
    } else {
        let mut file = read_file(entry.dir.join("chapter.md"), record.path.clone())?;
        let disk = read_vault(&vault.root)?;
        if disk.files.iter().chain(&vault.files).any(|other| {
            other.path == record.path
                || (file.navigation.id.is_some() && file.navigation.id == other.navigation.id)
        }) {
            return Err("Another chapter uses this path or ID.".into());
        }
        let dir = vault.root.join("Chapters");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let destination = dir.join(filename);
        move_file(&file.disk_path, &destination)?;
        file.disk_path = destination;
        vault.files.push(file);
        let _ = fs::remove_file(entry.dir.join("manuscript.json"));
    }
    let _ = fs::remove_dir(entry.dir);
    Ok(())
}

#[tauri::command]
pub(super) async fn manuscript_trash(
    state: tauri::State<'_, VaultState>,
) -> Result<Vec<Removed>, String> {
    with_vault(&state, |vault| list(vault)).await
}

#[tauri::command]
pub(super) async fn manage_manuscript(
    state: tauri::State<'_, VaultState>,
    change: Change,
) -> Result<VaultSnapshot, String> {
    with_vault(&state, move |vault| {
        match change {
            Change::Append { title, positions } => append(vault, title, positions)?,
            Change::Insert {
                frontmatter,
                body,
                positions,
            } => insert(vault, frontmatter, body, positions)?,
            Change::DeleteChapter { index } => remove(vault, index, None)?,
            Change::DeleteScene {
                index,
                scene,
                title,
                fragment,
                remaining,
            } => remove(vault, index, Some((scene, title, fragment, remaining)))?,
            Change::Restore { id, body } => restore(vault, &id, body)?,
        }
        Ok(vault.clone())
    })
    .await
}

fn rollback(file: &super::VaultFile) -> std::io::Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(
        file.disk_path
            .parent()
            .ok_or(std::io::ErrorKind::InvalidInput)?,
    )?;
    tmp.write_all(file.original.as_bytes())?;
    tmp.as_file()
        .set_permissions(fs::metadata(&file.disk_path)?.permissions())?;
    tmp.persist(&file.disk_path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chapter_and_scene_round_trip() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let mut vault = super::super::create_vault(tmp.path())?;
        let original = "First\n\n***\n\n<!-- scene: Title: Last -->\n\nLast";
        insert(
            &mut vault,
            "id: second\ntitle: Second\nposition: 2\n".into(),
            original.into(),
            vec![],
        )?;
        let scene = Some((1, "Last".into(), "Last".into(), "First".into()));
        remove(&mut vault, 1, scene.clone())?;
        let id = list(&vault)?.remove(0).id;
        assert_eq!(vault.files[1].body, "First");
        remove(&mut vault, 1, None)?;
        let chapter = list(&vault)?
            .into_iter()
            .find(|e| e.record.scene.is_none())
            .ok_or("missing chapter")?;
        assert!(restore(&mut vault, &id, None).is_err());
        fs::write(tmp.path().join(&chapter.record.path), "Conflict")?;
        assert!(restore(&mut vault, &chapter.id, None).is_err());
        fs::remove_file(tmp.path().join(&chapter.record.path))?;
        restore(&mut vault, &chapter.id, None)?;
        restore(&mut vault, &id, None)?;
        assert_eq!(vault.files[1].body, original);
        remove(&mut vault, 1, scene)?;
        vault.files[1].save("Updated")?;
        let id = list(&vault)?.remove(0).id;
        restore(&mut vault, &id, Some("Updated\n\n***\n\nLast".into()))?;
        assert!(vault.files[1].body.starts_with("Updated"));
        assert!(list(&vault)?.is_empty());
        Ok(())
    }

    #[test]
    fn new_chapter_reserves_deleted_filename() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let mut vault = super::super::create_vault(tmp.path())?;
        let original = vault.files[0].path.clone();
        remove(&mut vault, 0, None)?;
        let next = super::super::append_chapter(&mut vault)?;
        assert_ne!(next.path, original);
        let item = list(&vault)?.remove(0);
        restore(&mut vault, &item.id, None)?;
        assert_eq!(vault.files[1].path, original);
        Ok(())
    }

    #[test]
    fn append_reserves_trashed_positions_and_quotes_named_titles(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let mut vault = super::super::create_vault(tmp.path())?;
        insert(
            &mut vault,
            "id: second\nposition: 2\ntitle: Second\n".into(),
            "Original".into(),
            vec![],
        )?;
        remove(&mut vault, 1, None)?;
        append(&mut vault, Some("Part: Three #1".into()), vec![])?;
        let named = &vault.files[1];
        assert_eq!(named.navigation.title.as_deref(), Some("Part: Three #1"));
        assert_eq!(named.navigation.position, Some(3));
        assert!(named.frontmatter.contains("status: draft"));
        Uuid::parse_str(named.navigation.id.as_deref().ok_or("missing id")?)?;
        let item = list(&vault)?.remove(0);
        restore(&mut vault, &item.id, None)?;
        append(&mut vault, None, vec![])?;
        let chapters = threadmark_core::manuscript::chapters(tmp.path(), false)?;
        assert_eq!(
            chapters
                .iter()
                .map(|c| c.title.as_str())
                .collect::<Vec<_>>(),
            ["Chapter 1", "Second", "Part: Three #1", "Chapter 4"]
        );
        assert_eq!(vault.files[2].body, "Original");
        Ok(())
    }

    #[test]
    fn shifts_cannot_replace_an_existing_chapter_id() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let mut vault = super::super::create_vault(tmp.path())?;
        let original = vault.files[0].original.clone();
        let update = Position {
            index: 0,
            frontmatter: "id: different\ntitle: Chapter 1\nposition: 2\n".into(),
        };
        assert!(insert(
            &mut vault,
            "id: intro\nposition: 1\n".into(),
            String::new(),
            vec![update]
        )
        .is_err());
        let disk = read_vault(tmp.path())?;
        assert_eq!(disk.files.len(), 1);
        assert_eq!(disk.files[0].original, original);
        Ok(())
    }

    #[test]
    fn insertion_checks_disk_before_shifting() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let mut vault = super::super::create_vault(tmp.path())?;
        let shifted = vault.files[0]
            .frontmatter
            .replace("position: 1", "position: 2");
        let before = |vault: &mut VaultSnapshot| {
            insert(
                vault,
                "id: intro\ntitle: Intro\nposition: 1".into(),
                String::new(),
                vec![Position {
                    index: 0,
                    frontmatter: shifted.clone(),
                }],
            )
        };
        let first = vault.files[0].clone();
        fs::write(&first.disk_path, "External")?;
        assert!(before(&mut vault).is_err());
        assert_eq!(read_vault(tmp.path())?.files.len(), 1);
        fs::write(&first.disk_path, first.original)?;
        before(&mut vault)?;
        assert_eq!(vault.files[0].navigation.position, Some(2));
        assert!(before(&mut vault).is_err());
        Ok(())
    }
}
