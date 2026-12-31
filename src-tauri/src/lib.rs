mod about;
mod analysis;
mod database;
mod export;
mod manuscript;
mod plotting;
mod proofing;
mod sheets;
mod templates;
mod trash;
mod vaults;
use notify::{RecursiveMode, Watcher};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::Emitter;
use tauri::Manager;
use threadmark_core::parser::{body_and_word_count, navigation_document, Navigation};
use vaults::LastVault;

#[derive(Clone, serde::Serialize)]
struct VaultSnapshot {
    #[serde(skip)]
    root: PathBuf,
    name: String,
    files: Vec<VaultFile>,
    resume_index: Option<usize>,
    wpm: f64,
}

#[derive(Clone, serde::Serialize)]
struct VaultFile {
    #[serde(skip)]
    disk_path: PathBuf,
    #[serde(skip)]
    original: String,
    frontmatter: String,
    navigation: Navigation,
    path: String,
    words: usize,
    body: String,
}

fn read_vault(root: &Path) -> Result<VaultSnapshot, String> {
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    vaults::validate(&root)?;
    let mut files = Vec::new();
    let mut found = false;
    for folder in [
        "Chapters",
        "StoryBible/Characters",
        "StoryBible/Places",
        "StoryBible/Items",
    ] {
        let dir = root.join(folder);
        if !dir.try_exists().map_err(|e| e.to_string())? {
            continue;
        }
        found = true;
        for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            if !entry.file_type().map_err(|e| e.to_string())?.is_file()
                || !entry
                    .path()
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
            {
                continue;
            }
            let path = format!("{folder}/{}", entry.file_name().to_string_lossy());
            files.push(read_file(entry.path(), path)?);
        }
    }
    if !found {
        return Err("Choose a vault containing Chapters or StoryBible.".into());
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    let resume_index = files
        .iter()
        .enumerate()
        .max_by_key(|(_, file)| {
            fs::metadata(&file.disk_path)
                .and_then(|m| m.modified())
                .ok()
        })
        .map(|(index, _)| index);
    Ok(VaultSnapshot {
        resume_index,
        name: root
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        files,
        wpm: threadmark_core::goals::reading_speed(&root)
            .unwrap_or(threadmark_core::goals::DEFAULT_WPM),
        root,
    })
}

fn read_file(disk_path: PathBuf, path: String) -> Result<VaultFile, String> {
    if disk_path.canonicalize().as_ref().ok() != Some(&disk_path) {
        return Err(format!("{path}: file changed, moved, or is a link"));
    }
    let original = fs::read_to_string(&disk_path).map_err(|e| format!("{path}: {e}"))?;
    let text = original.trim_start_matches('\u{feff}');
    let (navigation, body, words) =
        navigation_document(text).map_err(|e| format!("{path}: {e}"))?;
    let mut header = text[..text.len() - body.len()].split_inclusive('\n');
    header.next();
    header.next_back();
    Ok(VaultFile {
        frontmatter: header.collect::<String>().replace("\r\n", "\n"),
        navigation,
        path,
        words,
        body: body.to_owned(),
        original,
        disk_path,
    })
}

type VaultState = std::sync::Arc<Mutex<Option<VaultSnapshot>>>;

// Keep filesystem access, YAML parsing and contention on the vault lock off IPC workers.
async fn vault_io<T: Send + 'static>(
    state: &VaultState,
    task: impl FnOnce(&VaultState) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let state = state.clone();
    tauri::async_runtime::spawn_blocking(move || task(&state))
        .await
        .map_err(|error| error.to_string())?
}
type WatchState = Mutex<Option<notify::RecommendedWatcher>>;

fn externally_changed(file: &VaultFile) -> Result<bool, String> {
    if file.disk_path.canonicalize().as_ref().ok() != Some(&file.disk_path) {
        return Err(format!("{}: file changed, moved, or is a link", file.path));
    }
    let disk = fs::read_to_string(&file.disk_path).map_err(|e| format!("{}: {e}", file.path))?;
    Ok(disk != file.original)
}

#[tauri::command]
async fn file_changed(state: tauri::State<'_, VaultState>, index: usize) -> Result<bool, String> {
    vault_io(&state, move |state| {
        let guard = state.lock().map_err(|_| "Vault unavailable")?;
        let file = guard
            .as_ref()
            .and_then(|v| v.files.get(index))
            .ok_or("Select a vault file first")?;
        externally_changed(file)
    })
    .await
}

fn refresh_selected(state: &VaultState, index: usize) -> Result<Option<VaultFile>, String> {
    let mut guard = state.lock().map_err(|_| "Vault unavailable")?;
    let file = guard
        .as_mut()
        .and_then(|v| v.files.get_mut(index))
        .ok_or("Select a vault file first")?;
    if !externally_changed(file)? {
        return Ok(None);
    }
    let refreshed = read_file(file.disk_path.clone(), file.path.clone())?;
    *file = refreshed.clone();
    Ok(Some(refreshed))
}

#[tauri::command]
async fn refresh_file(
    state: tauri::State<'_, VaultState>,
    index: usize,
) -> Result<Option<VaultFile>, String> {
    vault_io(&state, move |state| refresh_selected(state, index)).await
}

#[tauri::command]
async fn create_chapter(state: tauri::State<'_, VaultState>) -> Result<VaultFile, String> {
    vault_io(&state, move |state| {
        let mut guard = state.lock().map_err(|_| "Vault unavailable")?;
        append_chapter(guard.as_mut().ok_or("Open a vault first")?)
    })
    .await
}

fn append_chapter(vault: &mut VaultSnapshot) -> Result<VaultFile, String> {
    let dir = vault.root.join("Chapters");
    if dir.is_symlink() || vault.root.canonicalize().map_err(|e| e.to_string())? != vault.root {
        return Err("Cannot create a chapter in a linked folder".into());
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // Include chapters added outside the editor without changing open file indices.
    let disk = read_vault(&vault.root)?;
    let reserved = manuscript::reserved(vault)?;
    let files = disk.files.iter().chain(&vault.files);
    let mut number = files
        .clone()
        .filter(|f| f.path.starts_with("Chapters/"))
        .filter_map(|f| f.navigation.position)
        .max()
        .unwrap_or(0)
        .max(0);
    loop {
        number = number
            .checked_add(1)
            .ok_or("No chapter positions available")?;
        let id = format!("chapter-{number:03}");
        let path = format!("Chapters/{id}.md");
        if files
            .clone()
            .any(|f| f.path == path || f.navigation.id.as_deref() == Some(&id))
            || reserved
                .iter()
                .any(|(p, key)| p == &path || key.as_ref() == Some(&id))
        {
            continue;
        }
        let disk_path = vault.root.join(&path);
        let frontmatter =
            format!("id: {id}\ntitle: Chapter {number}\nposition: {number}\nstatus: draft\n");
        let original = format!("---\n{frontmatter}---\n");
        let (navigation, _, words) = navigation_document(&original).map_err(|e| e.to_string())?;
        let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
        tmp.write_all(original.as_bytes())
            .map_err(|e| e.to_string())?;
        match tmp.persist_noclobber(&disk_path) {
            Ok(_) => (),
            Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
        let file = VaultFile {
            disk_path,
            original,
            frontmatter,
            navigation,
            path,
            words,
            body: String::new(),
        };
        vault.files.push(file.clone());
        return Ok(file);
    }
}

impl VaultFile {
    fn save(&mut self, body: &str) -> Result<usize, String> {
        self.write_document(body, None)
    }

    fn write_document(&mut self, body: &str, metadata: Option<&str>) -> Result<usize, String> {
        let path = &self.disk_path;
        let dir = path.parent().ok_or("Missing vault directory")?;
        let verify = || -> Result<(), String> {
            if path.canonicalize().as_ref().ok() != Some(path)
                || fs::read_to_string(path).as_ref().ok() != Some(&self.original)
            {
                return Err(
                    "File changed or moved on disk. Copy your edits before reopening.".into(),
                );
            }
            Ok(())
        };
        verify()?;
        let permissions = fs::metadata(path).map_err(|e| e.to_string())?.permissions();
        if permissions.readonly() {
            return Err("File is read-only".into());
        }

        let newline = if self.original.contains("\r\n") {
            "\r\n"
        } else {
            "\n"
        };
        let mut text = if let Some(yaml) = metadata {
            let bom = if self.original.starts_with('\u{feff}') {
                "\u{feff}"
            } else {
                ""
            };
            let yaml = yaml.replace("\r\n", "\n").replace('\n', newline);
            format!(
                "{bom}---{newline}{yaml}{}---{newline}",
                if yaml.ends_with('\n') { "" } else { newline }
            )
        } else {
            self.original[..self.original.len() - self.body.len()].to_owned()
        };
        if text.ends_with("---") || text.ends_with("...") {
            text.push_str(newline);
        }
        let prefix = text.len();
        if body == self.body {
            text.push_str(body);
        } else {
            text.push_str(&body.replace("\r\n", "\n").replace('\n', newline));
        }
        let document = text.trim_start_matches('\u{feff}');
        let (navigation, parsed, words) =
            navigation_document(document).map_err(|e| e.to_string())?;
        if metadata.is_some() {
            use threadmark_core::parser::{parse_chapter_frontmatter, parse_entity_frontmatter};
            if self.path.starts_with("Chapters/") {
                parse_chapter_frontmatter(document).map_err(|e| e.to_string())?;
            } else {
                parse_entity_frontmatter(document).map_err(|e| e.to_string())?;
            }
        }
        if parsed != &text[prefix..] {
            return Err("Edit would introduce new YAML frontmatter".into());
        }

        let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
        tmp.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        tmp.as_file()
            .set_permissions(permissions)
            .map_err(|e| e.to_string())?;
        tmp.as_file().sync_all().map_err(|e| e.to_string())?;
        verify()?;
        tmp.persist(path).map_err(|e| e.to_string())?;
        if let Some(yaml) = metadata {
            self.frontmatter = yaml.to_owned();
        }
        self.navigation = navigation;
        self.body = parsed.to_owned();
        self.original = text;
        self.words = words;
        Ok(words)
    }
}

#[tauri::command]
async fn save_properties(
    state: tauri::State<'_, VaultState>,
    index: usize,
    body: Option<String>,
    frontmatter: String,
) -> Result<VaultFile, String> {
    vault_io(&state, move |state| {
        let mut guard = state.lock().map_err(|_| "Vault unavailable")?;
        let file = guard
            .as_mut()
            .and_then(|vault| vault.files.get_mut(index))
            .ok_or("Select a vault file first")?;
        let prose = body.unwrap_or_else(|| file.body.clone());
        file.write_document(&prose, Some(&frontmatter))?;
        Ok(file.clone())
    })
    .await
}

#[tauri::command]
async fn save_file(
    state: tauri::State<'_, VaultState>,
    index: usize,
    body: String,
) -> Result<usize, String> {
    vault_io(&state, move |state| save_selected(state, index, &body)).await
}

fn save_selected(state: &VaultState, index: usize, body: &str) -> Result<usize, String> {
    state
        .lock()
        .map_err(|_| "Vault unavailable")?
        .as_mut()
        .and_then(|vault| vault.files.get_mut(index))
        .ok_or("Select a vault file first")?
        .save(body)
}

#[derive(serde::Serialize)]
struct Revision {
    id: String,
    summary: String,
}

fn history_target(state: &VaultState, index: usize) -> Result<(PathBuf, PathBuf), String> {
    let guard = state.lock().map_err(|_| "Vault unavailable")?;
    let vault = guard.as_ref().ok_or("Open a vault first")?;
    let file = vault.files.get(index).ok_or("Select a vault file first")?;
    vaults::validate(&vault.root)?;
    Ok((vault.root.clone(), PathBuf::from(&file.path)))
}

fn review_history(root: &Path, path: &Path) -> Result<Vec<Revision>, String> {
    if !root.join(".git").exists() {
        return Ok(Vec::new());
    }
    threadmark_core::git_store::GitStore::open_existing(root)
        .and_then(|git| git.file_history(path))
        .map(|entries| {
            entries
                .into_iter()
                .map(|(id, summary)| Revision { id, summary })
                .collect()
        })
        .map_err(|e| e.to_string())
}

fn review_body(root: &Path, path: &Path, revision: &str) -> Result<String, String> {
    let text = threadmark_core::git_store::GitStore::open_existing(root)
        .and_then(|git| git.historical_file(path, revision))
        .map_err(|e| e.to_string())?;
    body_and_word_count(text.trim_start_matches('\u{feff}'))
        .map(|(body, _)| body.to_owned())
        .map_err(|e| e.to_string())
}

fn revision_root(state: &VaultState) -> Result<PathBuf, String> {
    let root = state
        .lock()
        .map_err(|_| "Vault unavailable")?
        .as_ref()
        .map(|vault| vault.root.clone())
        .ok_or_else(|| "Open a vault first.".to_owned())?;
    vaults::validate(&root)?;
    Ok(root)
}

#[tauri::command]
async fn load_book(
    state: tauri::State<'_, VaultState>,
) -> Result<threadmark_core::goals::book::Book, String> {
    vault_io(&state, |state| {
        threadmark_core::goals::book::load(&revision_root(state)?).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
async fn save_book(
    state: tauri::State<'_, VaultState>,
    expected: Option<String>,
    source: String,
) -> Result<f64, String> {
    vault_io(&state, move |state| {
        let mut guard = state.lock().map_err(|_| "Vault unavailable")?;
        let vault = guard.as_mut().ok_or("Open a vault first.")?;
        vaults::validate(&vault.root)?;
        vault.wpm = threadmark_core::goals::book::save(&vault.root, expected.as_deref(), source)
            .map_err(|e| e.to_string())?;
        Ok(vault.wpm)
    })
    .await
}

#[tauri::command]
async fn preview_revision(
    state: tauri::State<'_, VaultState>,
    initialize: bool,
) -> Result<Option<threadmark_core::git_store::RevisionPreview>, String> {
    let root = revision_root(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        use threadmark_core::git_store::GitStore;
        let store = if initialize {
            GitStore::open(&root)
        } else if root.join(".git").exists() {
            GitStore::open_existing(&root)
        } else {
            return Ok(None);
        };
        store
            .and_then(|git| git.preview_revision())
            .map(Some)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_revision(
    state: tauri::State<'_, VaultState>,
    token: String,
    message: String,
) -> Result<String, String> {
    let root = revision_root(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        threadmark_core::git_store::GitStore::open_existing(&root)
            .and_then(|git| git.save_revision(&token, &message))
            .map(|id| id.to_string())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn with_existing_git<T: Send + 'static>(
    root: PathBuf,
    action: impl FnOnce(threadmark_core::git_store::GitStore) -> threadmark_core::error::Result<T>
        + Send
        + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        threadmark_core::git_store::GitStore::open_existing(&root)
            .and_then(action)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn revision_timeline(
    state: tauri::State<'_, VaultState>,
    after: Option<String>,
    path: Option<String>,
    tagged: bool,
) -> Result<Vec<threadmark_core::git_store::TimelineEntry>, String> {
    let root = revision_root(&state)?;
    if !root.join(".git").exists() {
        return Ok(vec![]);
    }
    with_existing_git(root, move |git| {
        git.timeline(after.as_deref(), path.as_deref(), tagged)
    })
    .await
}

#[tauri::command]
async fn revision_patch(
    state: tauri::State<'_, VaultState>,
    revision: String,
    path: String,
) -> Result<String, String> {
    with_existing_git(revision_root(&state)?, move |git| {
        git.revision_patch(&revision, &path)
    })
    .await
}

#[tauri::command]
async fn mark_milestone(
    state: tauri::State<'_, VaultState>,
    revision: String,
    name: String,
) -> Result<(), String> {
    with_existing_git(revision_root(&state)?, move |git| {
        git.mark_milestone(&revision, &name)
    })
    .await
}

#[tauri::command]
async fn revision_status(
    state: tauri::State<'_, VaultState>,
) -> Result<Option<Vec<threadmark_core::git_store::RevisionFile>>, String> {
    let root = revision_root(&state)?;
    if !root.join(".git").exists() {
        return Ok(None);
    }
    with_existing_git(root, |git| git.revision_status().map(Some)).await
}

#[tauri::command]
async fn file_history(
    state: tauri::State<'_, VaultState>,
    index: usize,
) -> Result<Vec<Revision>, String> {
    let (root, path) = history_target(&state, index)?;
    tauri::async_runtime::spawn_blocking(move || review_history(&root, &path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn revision_body(
    state: tauri::State<'_, VaultState>,
    index: usize,
    revision: String,
) -> Result<String, String> {
    let (root, path) = history_target(&state, index)?;
    tauri::async_runtime::spawn_blocking(move || review_body(&root, &path, &revision))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn startup_theme() -> Result<Option<String>, String> {
    threadmark_core::settings::Settings::load_default()
        .map(|settings| settings.theme)
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn restore_vault<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<Option<VaultSnapshot>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LastVault>()
            .restore()?
            .map(|vault| watch_vault(&app, vault, None))
            .transpose()
    })
    .await
    .map_err(|e| e.to_string())?
}

// The folder is supplied by the native picker, never by a webview path.
type FolderChoice =
    std::pin::Pin<Box<dyn std::future::Future<Output = Option<rfd::FileHandle>> + Send>>;
struct FolderPicker(Box<dyn Fn(rfd::AsyncFileDialog) -> FolderChoice + Send + Sync>);

fn create_vault(root: &Path) -> Result<VaultSnapshot, String> {
    if fs::read_dir(root)
        .map_err(|e| e.to_string())?
        .next()
        .is_some()
    {
        return Err("Choose an empty folder for a new vault.".into());
    }
    threadmark_core::Vault::init(root).map_err(|e| e.to_string())?;
    let mut vault = read_vault(root)?;
    append_chapter(&mut vault)?;
    vault.resume_index = Some(0);
    Ok(vault)
}

fn create_named_vault(parent: &Path, name: &str, example: bool) -> Result<VaultSnapshot, String> {
    let name = name.trim();
    if name.is_empty()
        || name.ends_with('.')
        || name.contains(['/', '\\', ':'])
        || name.chars().any(char::is_control)
    {
        return Err(
            "Enter a single folder name without path separators or a trailing period.".into(),
        );
    }
    let root = parent.join(name);
    fs::create_dir(&root).map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => {
            "That name is already in use. Choose another name or location.".to_owned()
        }
        _ => e.to_string(),
    })?;
    if !example {
        return create_vault(&root);
    }
    threadmark_core::Vault::init_with_example(&root).map_err(|e| e.to_string())?;
    let mut vault = read_vault(&root)?;
    vault.resume_index = vault
        .files
        .iter()
        .position(|file| file.path == "Chapters/01.md");
    Ok(vault)
}

fn quick_parent<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    selected: Option<PathBuf>,
) -> Result<PathBuf, String> {
    if let Some(folder) = app.state::<LastVault>().quick_folder(selected)? {
        if !folder.is_dir() {
            return Err(
                "Quick Start folder unavailable. Choose another folder in Settings.".into(),
            );
        }
        return Ok(folder);
    }
    app.path()
        .document_dir()
        .map(|dir| dir.join("Threadmark"))
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn quick_start_folder<R: tauri::Runtime>(
    choose: bool,
    picker: tauri::State<'_, FolderPicker>,
    app: tauri::AppHandle<R>,
) -> Result<PathBuf, String> {
    let selected = if choose {
        (picker.0)(rfd::AsyncFileDialog::new().set_title("Choose the Quick Start folder"))
            .await
            .map(|dir| dir.path().to_owned())
    } else {
        None
    };
    quick_parent(&app, selected)
}

fn create_untitled(parent: &Path) -> Result<VaultSnapshot, String> {
    fs::create_dir_all(parent).map_err(|e| format!("Cannot create Quick Start folder: {e}"))?;
    for number in 1..=10000 {
        let name = if number == 1 {
            "Untitled Project".to_owned()
        } else {
            format!("Untitled Project {number}")
        };
        let root = parent.join(name);
        match fs::create_dir(&root) {
            Ok(()) => return create_vault(&root),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Cannot create project: {e}")),
        }
    }
    Err("Choose another Quick Start folder in Settings.".into())
}

#[tauri::command]
async fn quick_start<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<VaultSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let vault = create_untitled(&quick_parent(&app, None)?)?;
        watch_vault(&app, vault, None)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn close_vault(
    state: tauri::State<'_, VaultState>,
    watch: tauri::State<'_, WatchState>,
    db: tauri::State<'_, database::Database>,
    last: tauri::State<'_, LastVault>,
) -> Result<(), String> {
    let mut current = state.lock().map_err(|_| "Vault unavailable")?;
    let mut active = watch.lock().map_err(|_| "Vault watcher unavailable")?;
    let _index = database::INDEX_LOCK
        .lock()
        .map_err(|_| "Index unavailable")?;
    last.clear_last().map_err(|e| e.to_string())?;
    db.reset()?;
    active.take();
    current.take();
    Ok(())
}

#[tauri::command]
async fn open_vault<R: tauri::Runtime>(
    create: Option<bool>,
    example: Option<bool>,
    name: Option<String>,
    recent: Option<PathBuf>,
    locate: Option<PathBuf>,
    picker: tauri::State<'_, FolderPicker>,
    app: tauri::AppHandle<R>,
) -> Result<Option<VaultSnapshot>, String> {
    let create = create.unwrap_or(false);
    let folder = if recent.is_none() {
        let dialog = rfd::AsyncFileDialog::new().set_title(if create && name.is_some() {
            "Choose a parent folder for your new vault"
        } else if create {
            "Choose an empty folder for your new vault"
        } else {
            "Open Threadmark vault"
        });
        let Some(folder) = (picker.0)(dialog).await else {
            return Ok(None);
        };
        Some(folder)
    } else {
        None
    };
    tauri::async_runtime::spawn_blocking(move || {
        let last = app.state::<LastVault>();
        if let Some(old) = &locate {
            last.registered(old)?;
        }
        let vault = match folder {
            Some(dir) if create => match name {
                Some(name) => create_named_vault(dir.path(), &name, example.unwrap_or(false))?,
                None => create_vault(dir.path())?,
            },
            Some(dir) => read_vault(dir.path())?,
            None => last.open(&recent.ok_or("Missing vault")?)?,
        };
        watch_vault(&app, vault, locate.as_deref()).map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn watched_path(root: &Path, path: &Path) -> bool {
    let Ok(relative) = path.strip_prefix(root) else {
        return false;
    };
    let mut current = root.to_owned();
    for component in relative.components() {
        let std::path::Component::Normal(name) = component else {
            return false;
        };
        current.push(name);
        if name.to_string_lossy().starts_with('.') || current.is_symlink() {
            return false;
        }
    }
    relative.as_os_str().is_empty()
        || [
            "Chapters",
            "StoryBible",
            "StoryBible/Characters",
            "StoryBible/Places",
            "StoryBible/Items",
        ]
        .iter()
        .any(|folder| relative == Path::new(folder))
        || relative
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
}

fn watch_vault<R: tauri::Runtime>(
    handle: &tauri::AppHandle<R>,
    mut vault: VaultSnapshot,
    moved: Option<&Path>,
) -> Result<VaultSnapshot, String> {
    let app = handle.clone();
    let state = handle.state::<VaultState>();
    let watch = handle.state::<WatchState>();
    vaults::prepare(&mut vault)?;
    let root = vault.root.clone();
    let db = app.state::<database::Database>().inner().clone();
    let mut watcher = notify::RecommendedWatcher::new(
        move |result: notify::Result<notify::Event>| {
            let emitted = match result {
                Ok(event)
                    if !event.kind.is_access()
                        && event.paths.iter().any(|path| watched_path(&root, path)) =>
                {
                    app.emit("vault-changed", ())
                }
                Err(error) => app.emit("vault-watch-error", error.to_string()),
                _ => return,
            };
            if let Err(error) = emitted {
                eprintln!("Could not deliver vault watcher event: {error}");
            }
        },
        notify::Config::default().with_follow_symlinks(false),
    )
    .map_err(|e| format!("Cannot watch vault: {e}"))?;
    watcher
        .watch(&vault.root, RecursiveMode::Recursive)
        .map_err(|e| format!("Cannot watch vault: {e}"))?;
    // Stage the watcher first so a failed watch leaves the old vault usable.
    // The index lock drains any SQLite transaction before swapping active state.
    let mut current = state.lock().map_err(|_| "Vault unavailable")?;
    let mut active = watch.lock().map_err(|_| "Vault watcher unavailable")?;
    let _index = database::INDEX_LOCK
        .lock()
        .map_err(|_| "Index unavailable")?;
    handle
        .state::<LastVault>()
        .remember(&mut vault, moved)
        .map_err(|e| e.to_string())?;
    active.take();
    db.reset()?;
    *current = Some(vault.clone());
    *active = Some(watcher);
    Ok(vault)
}

#[cfg(test)]
fn select_vault(
    state: &VaultState,
    folder: Option<&Path>,
) -> Result<Option<VaultSnapshot>, String> {
    let Some(folder) = folder else {
        return Ok(None);
    };
    let vault = read_vault(folder)?;
    *state.lock().map_err(|_| "Vault unavailable")? = Some(vault.clone());
    Ok(Some(vault))
}

pub mod menu;

fn configure<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder
        .manage(VaultState::default())
        .manage(database::Database::default())
        .manage(WatchState::default())
        .manage(analysis::Engine::default())
        .manage(std::sync::Arc::new(proofing::Proofing::default()))
        .invoke_handler(tauri::generate_handler![
            export::export_manuscript,
            load_book,
            save_book,
            proofing::lint_range,
            proofing::lint_document,
            proofing::ignore_lint,
            proofing::add_to_dictionary,
            database::editor_index,
            database::search_vault,
            database::rebuild_db_index,
            database::get_db_status,
            analysis::model_status,
            analysis::ner_settings,
            analysis::save_ner_settings,
            analysis::install_model,
            analysis::analyze_chapter,
            analysis::paragraphs::analyze_paragraphs,
            vaults::vault_registry,
            open_vault,
            close_vault,
            quick_start,
            quick_start_folder,
            about::build_info,
            about::read_notice,
            startup_theme,
            restore_vault,
            create_chapter,
            plotting::plot_files,
            plotting::save_plot,
            manuscript::manage_manuscript,
            manuscript::manuscript_trash,
            sheets::create_sheet,
            trash::sheet_references,
            trash::trash_sheet,
            trash::list_sheet_trash,
            trash::restore_sheet,
            trash::purge_sheet,
            templates::sheet_template,
            templates::save_sheet_template,
            save_file,
            save_properties,
            file_changed,
            refresh_file,
            preview_revision,
            save_revision,
            revision_timeline,
            revision_patch,
            mark_milestone,
            revision_status,
            file_history,
            revision_body
        ])
}

pub fn desktop_builder() -> tauri::Builder<tauri::Wry> {
    let builder = tauri::Builder::default()
        .menu(menu::menu)
        .on_menu_event(menu::handle);
    configure(builder)
        .setup(|app| {
            app.manage(LastVault(app.path().app_config_dir().ok()));
            Ok(())
        })
        .manage(ureq::Agent::new())
        .manage(FolderPicker(Box::new(|dialog| {
            Box::pin(dialog.pick_folder())
        })))
}

#[cfg(test)]
mod tests;
