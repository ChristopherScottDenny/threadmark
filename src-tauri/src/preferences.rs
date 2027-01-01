use super::{analysis::settings_path, vault_io, VaultState};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Runtime, State};
use threadmark_core::preferences::{self, Edit, Snapshot};

fn vault_root(
    state: &Option<super::VaultSnapshot>,
    expected: Option<&str>,
) -> Result<Option<PathBuf>, String> {
    if let Some(key) = expected {
        let vault = state
            .as_ref()
            .filter(|v| v.preference_key == key)
            .ok_or("Vault changed. Reopen Settings.")?;
        super::vaults::validate(&vault.root)?;
        return Ok(Some(vault.root.clone()));
    }
    Ok(None)
}

#[tauri::command]
pub(super) async fn preferences<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, VaultState>,
    vault_key: Option<String>,
    scope: Option<String>,
    edit: Option<Edit>,
    legacy: Option<serde_json::Value>,
) -> Result<Snapshot, String> {
    let path = settings_path(&app)?;
    vault_io(&state, move |state| {
        let guard = state.lock().map_err(|_| "Vault unavailable")?;
        let root = vault_root(&guard, vault_key.as_deref())?;
        let load = || preferences::load(&path, root.as_deref()).map_err(|e| e.to_string());
        if let Some(stored) = legacy {
            preferences::migrate(&path, &stored).map_err(|e| e.to_string())?;
        }
        if let Some(edit) = edit {
            load()?;
            let target = match scope.as_deref() {
                Some("application") => path.clone(),
                Some("vault") => {
                    preferences::vault_path(root.as_deref().ok_or("Open a vault first")?)
                        .map_err(|e| e.to_string())?
                }
                _ => return Err("Unknown settings scope".into()),
            };
            preferences::edit(&target, scope.as_deref() == Some("vault"), &edit)
                .map_err(|e| e.to_string())?;
        }
        load()
    })
    .await
}

fn ensure_file(path: &Path) -> Result<PathBuf, String> {
    if path.is_symlink() {
        return Err("Linked settings file".into());
    }
    if !path.try_exists().map_err(|e| e.to_string())? {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::File::create_new(path).map_err(|e| e.to_string())?;
    }
    if !path.is_file() {
        return Err("Expected a regular settings file".into());
    }
    path.canonicalize().map_err(|e| e.to_string())
}

#[tauri::command]
pub(super) async fn open_preferences<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, VaultState>,
    vault_key: Option<String>,
) -> Result<(), String> {
    let app_path = settings_path(&app)?;
    vault_io(&state, move |state| {
        let guard = state.lock().map_err(|_| "Vault unavailable")?;
        let path = match vault_root(&guard, vault_key.as_deref())? {
            Some(root) => preferences::vault_path(&root).map_err(|e| e.to_string())?,
            None => app_path,
        };
        let file = ensure_file(&path)?;
        drop(guard);
        #[cfg(target_os = "macos")]
        let mut cmd = {
            let mut c = std::process::Command::new("open");
            c.arg("-t");
            c
        };
        #[cfg(windows)]
        let mut cmd = std::process::Command::new("notepad.exe");
        #[cfg(not(any(target_os = "macos", windows)))]
        let mut cmd = std::process::Command::new("xdg-open");
        let mut child = cmd.arg(file).spawn().map_err(|e| e.to_string())?;
        #[cfg(windows)]
        std::thread::spawn(move || child.wait());
        #[cfg(not(windows))]
        if !child.wait().map_err(|e| e.to_string())?.success() {
            return Err("Could not open settings file".into());
        }
        Ok(())
    })
    .await
}
