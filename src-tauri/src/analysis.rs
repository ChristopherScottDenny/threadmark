mod preferences;
use super::{VaultFile, VaultState};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::Manager;
use threadmark_core::settings::{
    default_settings_path, EntityExtractionBackend, EntityExtractionSettings,
};
use threadmark_core::{
    entity::{Alias, Entity, EntityKind, Source},
    extractor::{DictionaryExtractor, EntityExtractor, EntitySpan},
    ner::GlinerNer,
    normalize::{normalize_link, LinkKey},
    parser::parse_entity_frontmatter,
};

const VERSION: &str = "8142fb00740ccea973e64b1272949ff48653df5e";
struct Asset {
    remote: &'static str,
    name: &'static str,
    size: u64,
    sha: &'static str,
}
const ASSETS: [Asset; 2] = [
    Asset {
        remote: "tokenizer.json",
        name: "tokenizer.json",
        size: 8657198,
        sha: "677203884d026e721115cf0daccf70ec4239545a13d6619e3e66d7151e0c9ce3",
    },
    Asset {
        remote: "onnx/model_int8.onnx",
        name: "model_int8.onnx",
        size: 183403734,
        sha: "c76c90920547fd937aaf505e7f2de5ec73168bf1c25abbb55a298104cb061400",
    },
];

#[derive(Default, Clone)]
pub(super) struct Engine(Arc<Mutex<Option<(EntityExtractionSettings, GlinerNer)>>>);

#[derive(serde::Serialize)]
pub(super) struct ModelStatus {
    installed: bool,
    runtime: bool,
}

#[derive(Clone)]
struct Paths {
    dir: PathBuf,
    runtime: PathBuf,
}

impl Paths {
    fn new<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<Self, String> {
        #[cfg(test)]
        if let Some(paths) = app.try_state::<Paths>() {
            return Ok(paths.inner().clone());
        }
        let local = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
        let resources = if cfg!(debug_assertions) {
            None
        } else {
            Some(app.path().resource_dir().map_err(|e| e.to_string())?)
        };
        Ok(Self::from_dirs(local, resources))
    }

    fn from_dirs(local: PathBuf, resources: Option<PathBuf>) -> Self {
        let dir = local.join("models").join(VERSION);
        let name = format!(
            "{}onnxruntime{}",
            std::env::consts::DLL_PREFIX,
            std::env::consts::DLL_SUFFIX
        );
        let runtime = match resources {
            None => PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("runtime"),
            Some(resources) => resources.join(if cfg!(target_os = "macos") {
                "../Frameworks"
            } else {
                "runtime"
            }),
        }
        .join(name);
        Self { dir, runtime }
    }

    fn status(&self) -> ModelStatus {
        ModelStatus {
            installed: ASSETS.iter().all(|asset| {
                fs::metadata(self.dir.join(asset.name)).is_ok_and(|m| m.len() == asset.size)
            }),
            runtime: self.runtime.is_file(),
        }
    }

    fn load(&self, settings: &EntityExtractionSettings) -> Result<GlinerNer, String> {
        let runtime = std::env::var_os("ORT_DYLIB_PATH")
            .map(PathBuf::from)
            .or_else(|| settings.ort_library_path.clone())
            .unwrap_or_else(|| self.runtime.clone());
        if !runtime.is_file() {
            return Err("ONNX Runtime is unavailable.".into());
        }
        for (asset, path) in ASSETS
            .iter()
            .zip([&settings.tokenizer_path, &settings.model_path])
        {
            let file = path.as_ref().ok_or("Missing GLiNER file path")?;
            if file == &self.dir.join(asset.name) {
                verify(
                    asset,
                    fs::File::open(file).map_err(|e| e.to_string())?,
                    std::io::sink(),
                )?;
            } else if !file.is_file() {
                return Err(format!("Missing file: {}", file.display()));
            }
        }
        ort::init_from(runtime.to_string_lossy())
            .commit()
            .map_err(|e| e.to_string())?;
        // ORT is initialized above. Avoid modifying the process environment from a worker.
        let mut config = settings.clone();
        config.ort_library_path = None;
        GlinerNer::from_settings(&config).map_err(|e| e.to_string())
    }
}

fn verify(asset: &Asset, input: impl Read, mut output: impl Write) -> Result<(), String> {
    let mut hash = Sha256::new();
    let mut input = input.take(asset.size + 1);
    let mut buffer = [0u8; 65536];
    let mut total = 0;
    loop {
        let n = input.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
        output.write_all(&buffer[..n]).map_err(|e| e.to_string())?;
        total += n as u64;
    }
    if total != asset.size || format!("{:x}", hash.finalize()) != asset.sha {
        return Err(format!(
            "{} failed verification. Please retry the download.",
            asset.name
        ));
    }
    Ok(())
}

fn install(
    dir: &Path,
    assets: &[Asset],
    fetch: impl Fn(&Asset) -> Result<Box<dyn Read>, String>,
) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut staged = Vec::new();
    for asset in assets {
        let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
        verify(asset, fetch(asset)?, &mut file)?;
        staged.push((file, dir.join(asset.name)));
    }
    for (file, path) in staged {
        file.persist(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn download(agent: &ureq::Agent, asset: &Asset) -> Result<Box<dyn Read>, String> {
    let url = format!(
        "https://huggingface.co/onnx-community/gliner_small-v2.1/resolve/{VERSION}/{}",
        asset.remote
    );
    let response = agent
        .get(&url)
        .timeout(Duration::from_secs(900))
        .call()
        .map_err(|_| {
            format!(
                "Could not download {}. Check your connection and retry.",
                asset.name
            )
        })?;
    Ok(response.into_reader())
}

pub(super) fn settings_path<R: tauri::Runtime>(
    _app: &tauri::AppHandle<R>,
) -> Result<PathBuf, String> {
    // Mock desktop sessions must never read or overwrite the writer's preferences.
    #[cfg(test)]
    if let Some(paths) = _app.try_state::<Paths>() {
        return Ok(paths.dir.with_file_name("test-settings.toml"));
    }
    default_settings_path().ok_or_else(|| "Cannot locate user settings".into())
}

#[derive(serde::Serialize)]
pub(super) struct NerPreferences {
    configured: Option<EntityExtractionSettings>,
    managed: EntityExtractionSettings,
}

#[tauri::command]
pub(super) fn ner_settings<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<NerPreferences, String> {
    Ok(NerPreferences {
        configured: preferences::read(&settings_path(&app)?)?.1,
        managed: Paths::new(&app)?.managed(),
    })
}

#[tauri::command]
pub(super) fn save_ner_settings<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    settings: EntityExtractionSettings,
    engine: tauri::State<'_, Engine>,
) -> Result<(), String> {
    let mut model = engine
        .0
        .try_lock()
        .map_err(|_| "Wait for analysis or download to finish.")?;
    preferences::save(&settings_path(&app)?, settings)?;
    *model = None;
    Ok(())
}

#[tauri::command]
pub(super) fn model_status<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<ModelStatus, String> {
    Ok(Paths::new(&app)?.status())
}

#[tauri::command]
pub(super) async fn install_model<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    client: tauri::State<'_, ureq::Agent>,
    engine: tauri::State<'_, Engine>,
) -> Result<ModelStatus, String> {
    let paths = Paths::new(&app)?;
    let client = client.inner().clone();
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !paths.runtime.is_file() {
            return Err("ONNX Runtime is unavailable.".into());
        }
        let mut model = match engine.0.try_lock() {
            Ok(guard) => guard,
            Err(std::sync::TryLockError::Poisoned(error)) => error.into_inner(),
            Err(std::sync::TryLockError::WouldBlock) => {
                return Err("An analysis or download is already running.".into())
            }
        };
        install(&paths.dir, &ASSETS, |asset| download(&client, asset))?;
        *model = None;
        Ok(paths.status())
    })
    .await
    .map_err(|e| e.to_string())?
}

pub(super) fn catalog(files: &[VaultFile]) -> Vec<Entity> {
    files
        .iter()
        .filter(|file| file.path.starts_with("StoryBible/"))
        .enumerate()
        .map(|(i, file)| {
            let metadata = parse_entity_frontmatter(file.original.trim_start_matches('\u{feff}'))
                .ok()
                .flatten()
                .unwrap_or_default();
            let name = file.navigation.title.clone().unwrap_or_else(|| {
                Path::new(&file.path)
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .replace(['-', '_'], " ")
            });
            Entity {
                id: i as u32 + 1,
                canonical_name: normalize_link(&name),
                display_name: name,
                kind: metadata.entity_type.unwrap_or(
                    if file.path.starts_with("StoryBible/Items/") {
                        EntityKind::Object
                    } else if file.path.starts_with("StoryBible/Places/") {
                        EntityKind::Place
                    } else {
                        EntityKind::Person
                    },
                ),
                kind_source: Source::Discovered,
                aliases: metadata
                    .aliases
                    .unwrap_or_default()
                    .into_iter()
                    .map(|display| Alias {
                        key: normalize_link(&display),
                        display,
                    })
                    .collect(),
            }
        })
        .collect()
}

#[derive(serde::Serialize)]
pub(super) struct Finding {
    name: String,
    kind: EntityKind,
    known: bool,
    count: usize,
}

#[derive(serde::Serialize)]
pub(super) struct Analysis {
    findings: Vec<Finding>,
    gliner: bool,
    warning: Option<String>,
}

fn overlaps(a: &EntitySpan, b: &EntitySpan) -> bool {
    a.byte_start < b.byte_end && b.byte_start < a.byte_end
}

fn resolve<'a>(
    names: &'a BTreeMap<LinkKey, Vec<&'a Entity>>,
    dictionary: Vec<EntitySpan>,
    predictions: Vec<EntitySpan>,
) -> Vec<(EntitySpan, &'a [&'a Entity])> {
    let (mut hits, candidates): (Vec<_>, _) = dictionary
        .into_iter()
        .partition(|hit| hit.entity_type != EntityKind::Unknown);
    // Prefer exact Story Bible matches, then model detections, then heuristics.
    for hit in predictions.into_iter().chain(candidates) {
        if !hits.iter().any(|seen| overlaps(seen, &hit)) {
            hits.push(hit);
        }
    }
    hits.sort_by_key(|hit| hit.byte_start);
    hits.into_iter()
        .map(|hit| {
            let matches = names
                .get(&normalize_link(&hit.text))
                .map_or(&[][..], Vec::as_slice);
            (hit, matches)
        })
        .collect()
}

fn lookup(entities: &[Entity]) -> BTreeMap<LinkKey, Vec<&Entity>> {
    let mut names = BTreeMap::new();
    for entity in entities {
        for key in
            std::iter::once(&entity.canonical_name).chain(entity.aliases.iter().map(|a| &a.key))
        {
            let matches = names.entry(key.clone()).or_insert_with(Vec::new);
            // The same sheet can declare its own title as an alias.
            if matches
                .last()
                .is_none_or(|last: &&Entity| last.id != entity.id)
            {
                matches.push(entity);
            }
        }
    }
    names
}

fn unique<'a>(matches: &[&'a Entity]) -> Option<&'a Entity> {
    match matches {
        [entity] => Some(entity),
        _ => None,
    }
}

fn summarize(
    entities: &[Entity],
    dictionary: Vec<EntitySpan>,
    predictions: Vec<EntitySpan>,
) -> Vec<Finding> {
    let mut groups = BTreeMap::new();
    for (hit, matches) in resolve(&lookup(entities), dictionary, predictions) {
        let known = unique(matches);
        let (name, kind) = known
            .map(|e| (e.display_name.clone(), e.kind))
            .unwrap_or((hit.text, hit.entity_type));
        let group = groups
            .entry((normalize_link(&name), kind))
            .or_insert(Finding {
                name,
                kind,
                known: known.is_some(),
                count: 0,
            });
        group.count += 1;
    }
    groups.into_values().collect()
}

#[cfg(test)]
fn analyze(
    paths: &Paths,
    engine: &Engine,
    text: &str,
    entities: &[Entity],
) -> Result<Analysis, String> {
    analyze_configured(paths, engine, text, entities, Ok(None))
}

fn analyze_configured(
    paths: &Paths,
    engine: &Engine,
    text: &str,
    entities: &[Entity],
    configured: Result<Option<EntityExtractionSettings>, String>,
) -> Result<Analysis, String> {
    let dictionary = DictionaryExtractor
        .extract(text, entities)
        .map_err(|e| e.to_string())?;
    let result = predict(paths, engine, &[text], entities, configured)
        .map(|batch| batch.and_then(|mut hits| hits.pop()));
    let (predictions, warning) = match result {
        Ok(hits) => (hits, None),
        Err(error) => (None, Some(error)),
    };
    Ok(Analysis {
        gliner: predictions.is_some(),
        findings: summarize(entities, dictionary, predictions.unwrap_or_default()),
        warning,
    })
}

fn predict(
    paths: &Paths,
    engine: &Engine,
    paragraphs: &[&str],
    entities: &[Entity],
    configured: Result<Option<EntityExtractionSettings>, String>,
) -> Result<Option<Vec<Vec<EntitySpan>>>, String> {
    if paragraphs.iter().all(|text| text.trim().is_empty()) {
        Ok(None)
    } else {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let settings = match configured? {
                Some(settings) if settings.backend == EntityExtractionBackend::Dictionary => {
                    return Ok(None)
                }
                Some(settings) => settings,
                None if paths.status().installed => paths.managed(),
                None => return Ok(None),
            };
            let mut model = engine.0.lock().unwrap_or_else(|e| e.into_inner());
            if model.as_ref().is_none_or(|(key, _)| key != &settings) {
                *model = Some((settings.clone(), paths.load(&settings)?));
            }
            model
                .as_ref()
                .map(|(_, m)| {
                    m.extract_paragraphs(paragraphs, entities)
                        .map_err(|e| e.to_string())
                })
                .transpose()
        }))
        .unwrap_or_else(|_| Err("GLiNER could not start.".to_owned()))
    }
}

pub(super) mod paragraphs;

fn chapter_catalog(state: &VaultState, index: usize) -> Result<Vec<Entity>, String> {
    let guard = state.lock().map_err(|_| "Vault unavailable")?;
    let vault = guard.as_ref().ok_or("Open a vault first.")?;
    if !vault
        .files
        .get(index)
        .is_some_and(|f| f.path.starts_with("Chapters/"))
    {
        return Err("Select a chapter first.".into());
    }
    Ok(catalog(&vault.files)
        .into_iter()
        .filter(|entity| entity.kind != EntityKind::Object)
        .collect())
}

#[tauri::command]
pub(super) async fn analyze_chapter<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: tauri::State<'_, VaultState>,
    engine: tauri::State<'_, Engine>,
    index: usize,
    text: String,
) -> Result<Analysis, String> {
    let paths = Paths::new(&app)?;
    let engine = engine.inner().clone();
    let entities = chapter_catalog(&state, index)?;
    tauri::async_runtime::spawn_blocking(move || {
        let config = settings_path(&app).and_then(|p| preferences::read(&p).map(|(_, s)| s));
        analyze_configured(&paths, &engine, &text, &entities, config)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
pub(super) mod tests;
