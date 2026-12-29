use super::{read_vault, VaultSnapshot};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Serialize, Deserialize)]
struct Config {
    schema_version: u32,
    id: String,
    name: String,
}

pub(super) fn validate(root: &Path) -> Result<(), String> {
    if root.canonicalize().as_deref().ok() != Some(root) || !root.is_dir() {
        return Err("Vault folder moved or unavailable. Locate it again.".into());
    }
    for path in [
        "Chapters",
        "StoryBible",
        "StoryBible/Characters",
        "StoryBible/Places",
        "StoryBible/Items",
        ".threadmark",
        ".threadmark/config.json",
        ".gitignore",
        "book.yaml",
        ".git",
    ] {
        if root.join(path).is_symlink() {
            return Err(format!("Cannot use linked vault path {path}"));
        }
    }
    if root.join(".git").is_file() {
        return Err("The Git directory must be inside this vault.".into());
    }
    Ok(())
}

pub(super) fn prepare(vault: &mut VaultSnapshot) -> Result<(), String> {
    let root = &vault.root;
    validate(root)?;
    let dir = root.join(".threadmark");
    let path = dir.join("config.json");
    let config = match fs::read(&path) {
        Ok(data) => serde_json::from_slice::<Config>(&data)
            .map_err(|e| format!("Invalid vault config: {e}"))?,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            let config = Config {
                schema_version: 1,
                id: uuid::Uuid::new_v4().to_string(),
                name: vault.name.clone(),
            };
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
            serde_json::to_writer_pretty(&mut file, &config).map_err(|e| e.to_string())?;
            file.persist_noclobber(path).map_err(|e| e.to_string())?;
            config
        }
        Err(e) => return Err(e.to_string()),
    };
    if config.schema_version != 1 || config.name.trim().is_empty() || config.id.trim().is_empty() {
        return Err("Invalid or unsupported vault configuration".into());
    }
    threadmark_core::ensure_cache_is_ignored(root).map_err(|e| e.to_string())?;
    vault.name = config.name;
    Ok(())
}

#[derive(Serialize, Deserialize)]
pub(super) struct Recent {
    path: PathBuf,
    name: String,
    alias: Option<String>,
    opened: u64,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    unavailable: bool,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Registry {
    recent: Vec<Recent>,
    reopen: bool,
    last: Option<PathBuf>,
    quick_folder: Option<PathBuf>,
}

impl Registry {
    fn entry(&mut self, path: &Path) -> io::Result<&mut Recent> {
        self.recent
            .iter_mut()
            .find(|v| v.path == path)
            .ok_or_else(|| io::Error::other("Vault is no longer in the list"))
    }

    fn record(&mut self, path: PathBuf, name: String, moved: Option<&Path>) -> io::Result<()> {
        let previous = match moved {
            Some(old) => Some(self.entry(old)?),
            None => self.entry(&path).ok(),
        };
        let (alias, pinned) = previous
            .map(|v| (v.alias.clone(), v.pinned))
            .unwrap_or_default();
        self.recent
            .retain(|v| v.path != path && Some(v.path.as_path()) != moved);
        self.last = Some(path.clone());
        let opened = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        self.recent.insert(
            0,
            Recent {
                path,
                name,
                alias,
                pinned,
                opened,
                unavailable: false,
            },
        );
        self.trim_recent();
        Ok(())
    }

    fn trim_recent(&mut self) {
        let mut count = 0;
        self.recent.retain(|v| {
            if v.pinned {
                return true;
            }
            count += 1;
            count <= 20
        });
    }
}

// Serialize registry read-modify-write operations with successful mounts.
static REGISTRY_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(super) struct LastVault(pub Option<PathBuf>);

impl LastVault {
    fn dir(&self) -> io::Result<&Path> {
        self.0
            .as_deref()
            .ok_or_else(|| io::Error::other("App config directory unavailable"))
    }

    fn load(&self) -> io::Result<Registry> {
        let dir = self.dir()?;
        match fs::read(dir.join("vaults.json")) {
            Ok(bytes) => return Ok(serde_json::from_slice(&bytes)?),
            Err(e) if e.kind() == io::ErrorKind::NotFound => (),
            Err(e) => return Err(e),
        }
        let mut registry = Registry {
            recent: vec![],
            reopen: true,
            last: None,
            quick_folder: None,
        };
        match fs::read_to_string(dir.join("last-vault")) {
            Ok(value) => {
                let path = PathBuf::from(value);
                if !path.is_absolute() {
                    return Err(io::Error::other("Invalid saved vault path"));
                }
                let name = path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned();
                registry.record(path, name, None)?;
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => (),
            Err(e) => return Err(e),
        }
        Ok(registry)
    }

    fn save(&self, registry: &Registry) -> io::Result<()> {
        let dir = self.dir()?;
        fs::create_dir_all(dir)?;
        let mut file = tempfile::NamedTempFile::new_in(dir)?;
        serde_json::to_writer_pretty(&mut file, registry)?;
        file.persist(dir.join("vaults.json"))?;
        Ok(())
    }

    pub(super) fn remember(
        &self,
        vault: &mut VaultSnapshot,
        moved: Option<&Path>,
    ) -> io::Result<()> {
        let _lock = REGISTRY_LOCK
            .lock()
            .map_err(|_| io::Error::other("Vault registry unavailable"))?;
        let mut registry = self.load()?;
        registry.record(vault.root.clone(), vault.name.clone(), moved)?;
        if let Some(alias) = &registry.recent[0].alias {
            vault.name.clone_from(alias);
        }
        self.save(&registry)
    }

    pub(super) fn quick_folder(
        &self,
        selected: Option<PathBuf>,
    ) -> Result<Option<PathBuf>, String> {
        let _lock = REGISTRY_LOCK
            .lock()
            .map_err(|_| "Vault registry unavailable")?;
        let mut registry = self.load().map_err(|e| e.to_string())?;
        if let Some(folder) = selected {
            registry.quick_folder = Some(folder.canonicalize().map_err(|e| e.to_string())?);
            self.save(&registry).map_err(|e| e.to_string())?;
        }
        Ok(registry.quick_folder)
    }

    pub(super) fn clear_last(&self) -> io::Result<()> {
        let _lock = REGISTRY_LOCK
            .lock()
            .map_err(|_| io::Error::other("Vault registry unavailable"))?;
        let mut registry = self.load()?;
        registry.last = None;
        self.save(&registry)
    }

    pub(super) fn restore(&self) -> Result<Option<VaultSnapshot>, String> {
        let registry = self.load().map_err(|e| e.to_string())?;
        registry
            .last
            .filter(|_| registry.reopen)
            .map(|path| self.open(&path))
            .transpose()
    }

    pub(super) fn registered(&self, path: &Path) -> Result<PathBuf, String> {
        self.load()
            .and_then(|mut r| Ok(r.entry(path)?.path.clone()))
            .map_err(|e| e.to_string())
    }

    pub(super) fn open(&self, path: &Path) -> Result<VaultSnapshot, String> {
        let root = self.registered(path)?;
        validate(&root)?;
        read_vault(&root)
    }
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
pub(super) enum Action {
    List,
    Reopen { enabled: bool },
    Pin { path: PathBuf, enabled: bool },
    Rename { path: PathBuf, name: String },
    Remove { path: PathBuf },
    Reveal { path: PathBuf },
}

fn manage(last: &LastVault, action: Action) -> io::Result<Registry> {
    let _lock = REGISTRY_LOCK
        .lock()
        .map_err(|_| io::Error::other("Vault registry unavailable"))?;
    let mut registry = last.load()?;
    let changed = !matches!(action, Action::List | Action::Reveal { .. });
    match action {
        Action::List => (),
        Action::Reopen { enabled } => registry.reopen = enabled,
        Action::Pin { path, enabled } => {
            registry.entry(&path)?.pinned = enabled;
            registry.trim_recent();
        }
        Action::Rename { path, name } => {
            registry.entry(&path)?.alias =
                (!name.trim().is_empty()).then(|| name.trim().to_owned());
        }
        Action::Remove { path } => {
            registry.recent.retain(|v| v.path != path);
            if registry.last.as_ref() == Some(&path) {
                registry.last = None;
            }
        }
        Action::Reveal { path } => {
            let root = &registry.entry(&path)?.path;
            validate(root).map_err(io::Error::other)?;
            let program = if cfg!(target_os = "macos") {
                "open"
            } else if cfg!(windows) {
                "explorer.exe"
            } else {
                "xdg-open"
            };
            let status = std::process::Command::new(program).arg(root).status()?;
            if !cfg!(windows) && !status.success() {
                return Err(io::Error::other("Could not show vault folder"));
            }
        }
    }
    if changed {
        last.save(&registry)?;
    }
    for item in &mut registry.recent {
        item.unavailable = validate(&item.path).is_err()
            || ![
                "Chapters",
                "StoryBible/Characters",
                "StoryBible/Places",
                "StoryBible/Items",
            ]
            .iter()
            .any(|dir| item.path.join(dir).is_dir());
    }
    Ok(registry)
}

#[tauri::command]
pub(super) async fn vault_registry(
    last: tauri::State<'_, LastVault>,
    request: Action,
) -> Result<Registry, String> {
    let last = LastVault(last.0.clone());
    tauri::async_runtime::spawn_blocking(move || manage(&last, request))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrate_move_and_forget_without_deleting_files() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let dir = tmp.path().canonicalize()?;
        let original = dir.join("Novel");
        let moved = dir.join("New folder");
        fs::create_dir_all(original.join("Chapters"))?;
        fs::write(
            dir.join("last-vault"),
            original.to_string_lossy().as_bytes(),
        )?;
        let last = LastVault(Some(dir.clone()));
        let mut vault = last.restore()?.expect("legacy startup");
        prepare(&mut vault)?;
        let config = fs::read(original.join(".threadmark/config.json"))?;
        last.remember(&mut vault, None)?;
        manage(
            &last,
            Action::Rename {
                path: original.clone(),
                name: "Winter".into(),
            },
        )?;
        manage(
            &last,
            Action::Pin {
                path: original.clone(),
                enabled: true,
            },
        )?;
        manage(&last, Action::Reopen { enabled: false })?;
        assert!(last.restore()?.is_none());
        fs::rename(&original, &moved)?;
        assert!(manage(&last, Action::List)?.recent[0].unavailable);
        assert!(last.open(&moved).is_err());
        let mut vault = read_vault(&moved)?;
        prepare(&mut vault)?;
        assert_eq!(vault.name, "Novel");
        last.remember(&mut vault, Some(&original))?;
        assert_eq!(vault.name, "Winter");
        let list = manage(&last, Action::Reopen { enabled: true })?;
        assert_eq!(list.recent.len(), 1);
        assert!(list.recent[0].pinned);
        assert_eq!(last.restore()?.expect("restored").root, moved);
        manage(
            &last,
            Action::Remove {
                path: moved.clone(),
            },
        )?;
        assert!(last.restore()?.is_none());
        assert!(last.open(&moved).is_err());
        assert_eq!(fs::read(moved.join(".threadmark/config.json"))?, config);
        Ok(())
    }

    #[test]
    fn pins_survive_rotation_and_relocation() -> io::Result<()> {
        let mut registry: Registry = serde_json::from_str(
            r#"{"recent":[{"path":"old","name":"Novel","opened":0}],"reopen":true,"last":"old"}"#,
        )?;
        assert!(!registry.recent[0].pinned);
        registry.recent[0].pinned = true;
        for i in 0..25 {
            registry.record(i.to_string().into(), i.to_string(), None)?;
        }
        assert_eq!(registry.recent.len(), 21);
        registry.record("new".into(), "Novel".into(), Some(Path::new("old")))?;
        assert!(registry.recent[0].pinned);
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn rejects_redirected_metadata_and_registered_roots() -> Result<(), Box<dyn std::error::Error>>
    {
        use std::os::unix::fs::symlink;
        let tmp = tempfile::tempdir()?;
        let dir = tmp.path().canonicalize()?;
        let root = dir.join("Novel");
        fs::create_dir_all(root.join("Chapters"))?;
        fs::create_dir(root.join(".threadmark"))?;
        let last = LastVault(Some(dir.clone()));
        last.remember(&mut read_vault(&root)?, None)?;
        for path in [".threadmark/config.json", "book.yaml", ".gitignore", ".git"] {
            symlink(&dir, root.join(path))?;
            assert!(last.open(&root).is_err());
            fs::remove_file(root.join(path))?;
        }
        let moved = dir.join("Elsewhere");
        fs::rename(&root, &moved)?;
        symlink(moved, &root)?;
        assert!(last.restore().is_err());
        Ok(())
    }
}
