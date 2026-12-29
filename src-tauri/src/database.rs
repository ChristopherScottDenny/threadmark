use super::{revision_root, VaultState};
use serde::Serialize;
use std::{
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use threadmark_core::index::{self, EditorIndex, CACHE_PATH};

#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "lowercase")]
enum Phase {
    #[default]
    Indexing,
    Ready,
    Error,
}

#[derive(Clone, Default, Serialize)]
pub(crate) struct DbStatus {
    phase: Phase,
    bytes: u64,
    chapters: usize,
    entities: usize,
    synced: Option<u64>,
    error: Option<String>,
    #[serde(skip)]
    generation: u64,
}

#[derive(Clone, Default)]
pub(crate) struct Database(Arc<Mutex<DbStatus>>);

impl Database {
    fn lock(&self) -> Result<std::sync::MutexGuard<'_, DbStatus>, String> {
        self.0
            .lock()
            .map_err(|_| "Database status unavailable".into())
    }

    pub(crate) fn reset(&self) -> Result<(), String> {
        let mut state = self.lock()?;
        *state = DbStatus {
            generation: state.generation + 1,
            ..Default::default()
        };
        Ok(())
    }
}

#[tauri::command]
pub(crate) fn get_db_status(db: State<'_, Database>) -> Result<DbStatus, String> {
    Ok(db.lock()?.clone())
}

#[tauri::command]
pub(crate) async fn editor_index<R: Runtime>(app: AppHandle<R>) -> Result<EditorIndex, String> {
    update(app, false).await
}

#[tauri::command]
pub(crate) async fn rebuild_db_index<R: Runtime>(app: AppHandle<R>) -> Result<EditorIndex, String> {
    update(app, true).await
}

pub(super) static INDEX_LOCK: Mutex<()> = Mutex::new(());

async fn update<R: Runtime>(app: AppHandle<R>, rebuild: bool) -> Result<EditorIndex, String> {
    let generation = app.state::<Database>().lock()?.generation;
    let root = revision_root(&app.state::<VaultState>())?;
    tauri::async_runtime::spawn_blocking(move || {
        // Serialize rebuilds and watcher refreshes without blocking status reads.
        let _guard = INDEX_LOCK.lock().map_err(|_| "Index unavailable")?;
        super::vaults::validate(&root)?;
        let db = app.state::<Database>();
        let publish = |change: &dyn Fn(&mut DbStatus)| -> Result<(), String> {
            let mut state = db.lock()?;
            if state.generation != generation {
                return Err("Vault changed during indexing".into());
            }
            change(&mut state);
            app.emit("db-status-changed", &*state)
                .map_err(|e| e.to_string())
        };
        publish(&|state| {
            state.phase = Phase::Indexing;
            state.error = None;
        })?;
        let result = (if rebuild {
            index::rebuild_editor(&root)
        } else {
            index::refresh_editor(&root)
        })
        .map_err(|e| e.to_string());
        let bytes = root
            .join(CACHE_PATH)
            .symlink_metadata()
            .map_or(0, |m| m.len());
        publish(&|state| {
            state.bytes = bytes;
            match &result {
                Ok(data) => {
                    state.chapters = data.chapters;
                    state.entities = data.entities.len();
                    if data.skipped.is_empty() {
                        state.phase = Phase::Ready;
                        state.synced = SystemTime::now()
                            .duration_since(UNIX_EPOCH)
                            .ok()
                            .map(|t| t.as_secs());
                    } else {
                        state.phase = Phase::Error;
                        state.error = Some(format!("Skipped files: {}", data.skipped.join(", ")));
                    }
                }
                Err(reason) => {
                    state.phase = Phase::Error;
                    state.error = Some(reason.clone());
                }
            }
        })?;
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize, Debug)]
pub(crate) struct SearchError {
    message: String,
    offset: Option<usize>,
}

impl From<String> for SearchError {
    fn from(message: String) -> Self {
        Self {
            message,
            offset: None,
        }
    }
}

#[tauri::command]
pub(crate) async fn search_vault<R: Runtime>(
    app: AppHandle<R>,
    request: index::search::Request,
) -> Result<Vec<index::search::FileResult>, SearchError> {
    let generation = app.state::<Database>().lock()?.generation;
    let root = revision_root(&app.state::<VaultState>())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = INDEX_LOCK
            .lock()
            .map_err(|_| "Index unavailable".to_owned())?;
        super::vaults::validate(&root)?;
        if app.state::<Database>().lock()?.generation != generation {
            return Err("Vault changed during search".to_owned().into());
        }
        index::search::search(&root, &request).map_err(|e| match e {
            threadmark_core::error::ThreadmarkError::SearchSyntax { offset, message } => {
                SearchError {
                    offset: Some(offset),
                    message,
                }
            }
            other => other.to_string().into(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
