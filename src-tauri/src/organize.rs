use super::{read_file, trash::with_vault, VaultSnapshot, VaultState};
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};
use threadmark_core::reorder::{Book, Item};

#[derive(Default)]
pub(super) struct Session {
    root: PathBuf,
    revision: u64,
    current: Option<Book>,
    undo: Option<Book>,
}
pub(super) type Organizer = Arc<Mutex<Session>>;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub(super) enum Request {
    Open,
    Move {
        source: String,
        target: String,
        after: bool,
    },
    Add {
        title: String,
        description: String,
    },
    Undo,
}
#[derive(Serialize)]
pub(super) struct Response {
    vault: VaultSnapshot,
    outline: Item,
    revision: u64,
    undo: bool,
}

#[tauri::command]
pub(super) async fn organize(
    state: tauri::State<'_, VaultState>,
    session: tauri::State<'_, Organizer>,
    request: Request,
    revision: u64,
) -> Result<Response, String> {
    let session = session.inner().clone();
    with_vault(&state, move |vault| {
        let mut s = session.lock().map_err(|_| "Organizer unavailable")?;
        let root = &vault.root;
        let load = || Book::load(root).map_err(|e| e.to_string());
        let mut book = load()?;
        if book.chapter_count()
            != vault
                .files
                .iter()
                .filter(|f| f.path.starts_with("Chapters/"))
                .count()
        {
            return Err("Chapter list changed. Reload the vault.".into());
        }
        for f in &vault.files {
            if f.path.starts_with("Chapters/") && book.original(&f.path) != Some(&f.original) {
                return Err(format!("{} changed on disk. Reload the vault.", f.path));
            }
        }
        if matches!(request, Request::Open) {
            if s.root != *root
                || s.undo
                    .as_ref()
                    .is_some_and(|prior| !book.matches_result(prior))
            {
                s.undo = None;
                s.root = root.clone()
            }
        } else {
            if revision != s.revision || s.root != *root {
                return Err("Reopen Organize to refresh.".into());
            }
            let undo = matches!(request, Request::Undo);
            let mut plan = if undo {
                s.undo.clone()
            } else {
                s.current.clone()
            }
            .ok_or("Reopen Organize to refresh.")?;
            match request {
                Request::Move {
                    source,
                    target,
                    after,
                } => plan.relocate(&source, &target, after),
                Request::Add { title, description } => plan.add_act(&title, &description),
                Request::Undo => Ok(()),
                Request::Open => unreachable!(),
            }
            .map_err(|e| e.to_string())?;
            plan.apply(root, undo).map_err(|e| e.to_string())?;
            let refresh = || -> Result<_, String> {
                let next = load()?;
                let mut files = vault.files.clone();
                for f in &mut files {
                    if f.path.starts_with("Chapters/")
                        && next.original(&f.path) != Some(&f.original)
                    {
                        *f = read_file(f.disk_path.clone(), f.path.clone())?;
                    }
                }
                Ok((next, files))
            };
            match refresh() {
                Ok((next, files)) => {
                    book = next;
                    vault.files = files;
                }
                Err(reason) => {
                    plan.apply(root, !undo)
                        .map_err(|e| format!("{reason}. Could not roll back: {e}"))?;
                    return Err(reason);
                }
            }
            if !plan.changed().is_empty() {
                s.undo = (!undo).then_some(plan)
            }
        }
        s.revision += 1;
        let outline = book.outline().clone();
        s.current = Some(book);
        Ok(Response {
            vault: vault.clone(),
            outline,
            revision: s.revision,
            undo: s.undo.is_some(),
        })
    })
    .await
}
