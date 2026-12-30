use super::{externally_changed, trash::with_vault, VaultFile, VaultSnapshot, VaultState};
use std::{collections::BTreeMap, fs, io::Write, path::PathBuf};

type Threads = BTreeMap<String, String>;

fn directory(vault: &VaultSnapshot) -> Result<PathBuf, String> {
    let dir = vault.root.join("Plot Threads");
    if dir.is_symlink() || vault.root.canonicalize().ok().as_ref() != Some(&vault.root) {
        return Err("Plot folder moved or linked".into());
    }
    Ok(dir)
}

fn load(vault: &VaultSnapshot) -> Result<Threads, String> {
    let dir = directory(vault)?;
    let mut files = Threads::new();
    if !dir.try_exists().map_err(|e| e.to_string())? {
        return Ok(files);
    }
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
            && entry.file_type().map_err(|e| e.to_string())?.is_file()
        {
            let name = entry
                .file_name()
                .into_string()
                .map_err(|_| "Invalid plot filename")?;
            files.insert(name, fs::read_to_string(path).map_err(|e| e.to_string())?);
        }
    }
    Ok(files)
}

#[tauri::command]
pub(super) async fn plot_files(state: tauri::State<'_, VaultState>) -> Result<Threads, String> {
    with_vault(&state, |v| load(v)).await
}

#[derive(serde::Deserialize)]
pub(super) struct ChapterEdit {
    path: String,
    before: String,
    body: String,
}

#[derive(serde::Deserialize)]
pub(super) struct ThreadEdit {
    name: String,
    before: Option<String>,
    body: Option<String>,
}

fn write_thread(v: &VaultSnapshot, edit: ThreadEdit) -> Result<(), String> {
    let dir = directory(v)?;
    let name = edit.name;
    if name.contains(['/', '\\', ':'])
        || !name.to_ascii_lowercase().ends_with(".md")
        || load(v)?.get(&name) != edit.before.as_ref()
    {
        return Err("Thread changed on disk. Reload the timeline.".into());
    }
    let path = dir.join(name);
    let Some(body) = edit.body else {
        if edit.before.is_none() {
            return Err("Missing thread".into());
        }
        return fs::remove_file(path).map_err(|e| e.to_string());
    };
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    tmp.write_all(body.as_bytes()).map_err(|e| e.to_string())?;
    tmp.as_file().sync_all().map_err(|e| e.to_string())?;
    if let Some(before) = edit.before {
        if path.is_symlink() || fs::read_to_string(&path).ok() != Some(before) {
            return Err("Thread changed on disk".into());
        }
        tmp.persist(path).map_err(|e| e.to_string())?;
    } else {
        tmp.persist_noclobber(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn apply(
    v: &mut VaultSnapshot,
    chapters: Vec<ChapterEdit>,
    threads: Vec<ThreadEdit>,
) -> Result<Vec<VaultFile>, String> {
    let mut changes = BTreeMap::new();
    for edit in chapters {
        let index = v
            .files
            .iter()
            .position(|f| f.path == edit.path && f.path.starts_with("Chapters/"))
            .ok_or("Missing chapter")?;
        let file = &v.files[index];
        if edit.before != file.body
            || externally_changed(file)?
            || changes.insert(index, edit.body).is_some()
        {
            return Err("Chapter changed. Refresh before moving beats.".into());
        }
    }
    // Publish the updated in-memory files only after all writes succeed.
    let mut written = Vec::new();
    let mut inverses = Vec::new();
    let result = (|| {
        for (index, body) in changes {
            let mut next = v.files[index].clone();
            next.save(&body)?;
            written.push((index, next));
        }
        for edit in threads {
            let inverse = ThreadEdit {
                name: edit.name.clone(),
                body: edit.before.clone(),
                before: edit.body.clone(),
            };
            write_thread(v, edit)?;
            inverses.push(inverse);
        }
        Ok(())
    })();
    if let Err(reason) = result {
        let mut failed = Vec::new();
        for inverse in inverses.into_iter().rev() {
            let name = inverse.name.clone();
            if write_thread(v, inverse).is_err() {
                failed.push(name);
            }
        }
        for (index, mut next) in written {
            if next.save(&v.files[index].body).is_err() {
                failed.push(next.path)
            }
        }
        if !failed.is_empty() {
            return Err(format!(
                "{reason}. Could not restore {failed:?}. Reopen the vault and review these files."
            ));
        }
        return Err(reason);
    }
    Ok(written
        .into_iter()
        .map(|(index, file)| {
            v.files[index] = file.clone();
            file
        })
        .collect())
}

#[tauri::command]
pub(super) async fn save_plot(
    state: tauri::State<'_, VaultState>,
    chapters: Vec<ChapterEdit>,
    threads: Vec<ThreadEdit>,
) -> Result<Vec<VaultFile>, String> {
    with_vault(&state, move |v| apply(v, chapters, threads)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reopen_shared_range_and_reject_stale_move() -> Result<(), Box<dyn std::error::Error>> {
        let root = tempfile::tempdir()?;
        let mut vault = super::super::create_vault(root.path())?;
        super::super::append_chapter(&mut vault)?;
        let start = "Before\n\n<!-- beat:\nid: shared\nlabel: Reveal\n-->\n\nAfter";
        let end = "Finale\n\n<!-- beat-end: shared -->";
        let changes = vault
            .files
            .iter()
            .zip([start, end])
            .map(|(file, body)| ChapterEdit {
                path: file.path.clone(),
                before: file.body.clone(),
                body: body.into(),
            })
            .collect();
        let thread = |id: &str, milestone: &str| {
            ThreadEdit{
            name:format!("{id}.md"),before:None,
            body:Some(format!("---\nid: {id}\ntitle: {id}\ncolor: '#123456'\nbeats:\n  - id: shared\n    milestone: {milestone}\n---\n"))
        }
        };
        apply(&mut vault, changes, vec![thread("mystery", "climax")])?;
        apply(&mut vault, vec![], vec![thread("romance", "development")])?;
        let mut reopened = super::super::read_vault(root.path())?;
        assert_eq!(reopened.files.len(), 2);
        assert_eq!(reopened.files[0].body, start);
        assert_eq!(reopened.files[1].body, end);
        assert_eq!(load(&reopened)?.len(), 2);
        let stale = reopened
            .files
            .iter()
            .map(|f| ChapterEdit {
                path: f.path.clone(),
                before: f.body.clone(),
                body: "Moved".into(),
            })
            .collect();
        fs::write(&reopened.files[1].disk_path, "External edit")?;
        assert!(apply(&mut reopened, stale, vec![]).is_err());
        assert_eq!(
            fs::read_to_string(&reopened.files[0].disk_path)?,
            reopened.files[0].original
        );
        assert_eq!(
            fs::read_to_string(&reopened.files[1].disk_path)?,
            "External edit"
        );
        Ok(())
    }

    #[test]
    fn stale_thread_rolls_back_chapters() -> Result<(), Box<dyn std::error::Error>> {
        let root = tempfile::tempdir()?;
        let mut vault = super::super::create_vault(root.path())?;
        let edit = || ThreadEdit {
            name: "arc.md".into(),
            before: None,
            body: Some("original".into()),
        };
        apply(&mut vault, vec![], vec![edit()])?;
        let file = vault.files[0].clone();
        let change = ChapterEdit {
            path: file.path,
            before: file.body,
            body: "<!-- beat-end: a -->".into(),
        };
        assert!(apply(
            &mut vault,
            vec![change],
            vec![
                ThreadEdit {
                    name: "other.md".into(),
                    ..edit()
                },
                edit()
            ]
        )
        .is_err());
        assert_eq!(fs::read_to_string(file.disk_path)?, file.original);
        assert!(!load(&vault)?.contains_key("other.md"));
        assert_eq!(load(&vault)?["arc.md"], "original");
        Ok(())
    }
}
