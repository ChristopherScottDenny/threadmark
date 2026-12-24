use super::{Paths, ASSETS};
use std::{fs, io::Write, path::Path};
use threadmark_core::settings::{EntityExtractionSettings, Settings};
use toml_edit::{value, Array, DocumentMut, Item, Table};

pub(super) fn read(path: &Path) -> Result<(DocumentMut, Option<EntityExtractionSettings>), String> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.to_string()),
    };
    let doc = text.parse::<DocumentMut>().map_err(|e| e.to_string())?;
    let settings = Settings::parse(&text, path).map_err(|e| e.to_string())?;
    let configured = doc.get("entity_extraction").is_some();
    Ok((doc, configured.then_some(settings.entity_extraction)))
}

pub(super) fn save(path: &Path, settings: EntityExtractionSettings) -> Result<(), String> {
    let (mut doc, _) = read(path)?;
    if settings.labels.is_empty() || settings.labels.iter().any(|s| s.trim().is_empty()) {
        return Err("Enter at least one non-empty label.".into());
    }
    Settings {
        entity_extraction: settings.clone(),
        ..Default::default()
    }
    .validate()
    .map_err(|e| e.to_string())?;
    let section = doc
        .entry("entity_extraction")
        .or_insert(Item::Table(Table::new()))
        .as_table_like_mut()
        .ok_or("Invalid entity extraction settings")?;
    let mut set = |key: &str, mut next: Item| {
        if let (Some(old), Some(new)) = (
            section.get(key).and_then(Item::as_value),
            next.as_value_mut(),
        ) {
            *new.decor_mut() = old.decor().clone();
        }
        section.insert(key, next);
    };
    use threadmark_core::settings::EntityExtractionBackend::*;
    set(
        "backend",
        value(match settings.backend {
            Dictionary => "dictionary",
            Gliner => "gliner",
        }),
    );
    set(
        "labels",
        value(
            settings
                .labels
                .iter()
                .map(String::as_str)
                .collect::<Array>(),
        ),
    );
    set(
        "minimum_confidence",
        value(f64::from(settings.minimum_confidence)),
    );
    for (key, file) in [
        ("model_path", settings.model_path),
        ("tokenizer_path", settings.tokenizer_path),
        ("ort_library_path", settings.ort_library_path),
    ] {
        if let Some(file) = file {
            if file.as_os_str().is_empty() {
                return Err(format!("Empty {key}"));
            }
            section.insert(key, value(file.to_str().ok_or("Invalid path")?));
        } else {
            section.remove(key);
        }
    }
    let text = doc.to_string();
    Settings::parse(&text, path).map_err(|e| e.to_string())?;
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    tmp.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

impl Paths {
    pub(super) fn managed(&self) -> EntityExtractionSettings {
        EntityExtractionSettings {
            backend: threadmark_core::settings::EntityExtractionBackend::Gliner,
            tokenizer_path: Some(self.dir.join(ASSETS[0].name)),
            model_path: Some(self.dir.join(ASSETS[1].name)),
            ..Default::default()
        }
    }
}

#[test]
fn preferences_round_trip() -> Result<(), String> {
    let tmp = tempfile::tempdir().map_err(|e| e.to_string())?;
    let path = tmp.path().join("settings.toml");
    fs::write(&path, "theme = 'nord' # keep\n[other]\nkey = 1\n").map_err(|e| e.to_string())?;
    assert!(read(&path)?.1.is_none());
    let paths = Paths {
        dir: tmp.path().into(),
        runtime: tmp.path().join("runtime"),
    };
    let mut config = paths.managed();
    config.minimum_confidence = 0.75;
    config.labels = vec!["organization".into()];
    save(&path, config.clone())?;
    let (doc, loaded) = read(&path)?;
    assert!(doc.to_string().contains("# keep"));
    assert_eq!(doc["other"]["key"].as_integer(), Some(1));
    let loaded = loaded.ok_or("missing settings")?;
    assert_eq!(loaded.labels, config.labels);
    assert_eq!(loaded.minimum_confidence, 0.75);
    config.minimum_confidence = 2.0;
    assert!(save(&path, config).is_err());
    assert_eq!(read(&path)?.0.to_string(), doc.to_string());
    Ok(())
}
