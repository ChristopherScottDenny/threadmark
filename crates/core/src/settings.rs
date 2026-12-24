//! User-level application settings.
//!
//! Settings live outside a story vault so machine-specific paths to model and
//! runtime files are not stored in a portable project. Set
//! `THREADMARK_SETTINGS` to override the platform default location.

use crate::error::{Result, ThreadmarkError};
use serde::{Deserialize, Serialize};
use std::{
    env, fs,
    path::{Path, PathBuf},
};

/// Available entity extraction engines.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EntityExtractionBackend {
    /// Deterministic name and alias matching plus capitalized phrase discovery.
    #[default]
    Dictionary,
    /// Optional local GLiNER ONNX inference.
    Gliner,
}

/// User-level Threadmark configuration.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Settings {
    /// Optional desktop startup theme.
    pub theme: Option<String>,
    /// Entity extraction backend and local model configuration.
    pub entity_extraction: EntityExtractionSettings,
}

/// Settings shared by the CLI and desktop entity analysis.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(default)]
pub struct EntityExtractionSettings {
    /// Selected extraction backend.
    pub backend: EntityExtractionBackend,
    /// Path to the backend's ONNX model, when required.
    pub model_path: Option<PathBuf>,
    /// Path to the model's matching tokenizer JSON, when required.
    pub tokenizer_path: Option<PathBuf>,
    /// Zero-shot labels sent to the model.
    pub labels: Vec<String>,
    /// Minimum model probability to return, from 0.0 through 1.0.
    pub minimum_confidence: f32,
    /// Optional ONNX Runtime shared library path. `ORT_DYLIB_PATH` takes
    /// precedence when it is already set in the process environment.
    pub ort_library_path: Option<PathBuf>,
}

impl Default for EntityExtractionSettings {
    fn default() -> Self {
        Self {
            backend: EntityExtractionBackend::Dictionary,
            model_path: None,
            tokenizer_path: None,
            labels: vec!["person".into(), "place".into()],
            minimum_confidence: 0.5,
            ort_library_path: None,
        }
    }
}

impl Settings {
    /// Loads settings from a specific TOML file.
    pub fn load(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref();
        let contents = fs::read_to_string(path).map_err(|source| ThreadmarkError::IoAt {
            path: path.to_path_buf(),
            source,
        })?;
        Self::parse(&contents, path)
    }

    /// Loads the user settings file when present, otherwise returns defaults.
    pub fn load_default() -> Result<Self> {
        let Some(path) = default_settings_path() else {
            return Ok(Self::default());
        };
        match Self::load(&path) {
            Ok(settings) => Ok(settings),
            Err(ThreadmarkError::IoAt { source, .. })
                if source.kind() == std::io::ErrorKind::NotFound =>
            {
                Ok(Self::default())
            }
            Err(error) => Err(error),
        }
    }

    /// Parses and validates settings from TOML text.
    pub fn parse(contents: &str, source: impl AsRef<Path>) -> Result<Self> {
        let settings: Self = toml::from_str(contents).map_err(|error| {
            ThreadmarkError::Parse(format!(
                "invalid settings in {}: {error}",
                source.as_ref().display()
            ))
        })?;
        settings.validate()?;
        Ok(settings)
    }

    /// Validates settings that apply independently of the selected backend.
    pub fn validate(&self) -> Result<()> {
        let extraction = &self.entity_extraction;
        if !extraction.minimum_confidence.is_finite()
            || !(0.0..=1.0).contains(&extraction.minimum_confidence)
        {
            return Err(ThreadmarkError::Parse(
                "entity_extraction.minimum_confidence must be between 0.0 and 1.0".into(),
            ));
        }
        if extraction.backend == EntityExtractionBackend::Gliner {
            if extraction.model_path.is_none() {
                return Err(ThreadmarkError::Parse(
                    "entity_extraction.model_path is required for the gliner backend".into(),
                ));
            }
            if extraction.tokenizer_path.is_none() {
                return Err(ThreadmarkError::Parse(
                    "entity_extraction.tokenizer_path is required for the gliner backend".into(),
                ));
            }
            if extraction.labels.is_empty() {
                return Err(ThreadmarkError::Parse(
                    "entity_extraction.labels must contain at least one label".into(),
                ));
            }
        }
        Ok(())
    }
}

/// Returns the user settings path, honoring `THREADMARK_SETTINGS` first.
pub fn default_settings_path() -> Option<PathBuf> {
    if let Some(path) = env::var_os("THREADMARK_SETTINGS") {
        return Some(PathBuf::from(path));
    }

    #[cfg(target_os = "macos")]
    let config_root = env::var_os("HOME")
        .map(PathBuf::from)
        .map(|home| home.join("Library/Application Support"));

    #[cfg(target_os = "windows")]
    let config_root = env::var_os("APPDATA").map(PathBuf::from);

    #[cfg(all(unix, not(target_os = "macos")))]
    let config_root = env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| {
            env::var_os("HOME")
                .map(PathBuf::from)
                .map(|home| home.join(".config"))
        });

    #[cfg(not(any(unix, target_os = "windows")))]
    let config_root: Option<PathBuf> = None;

    config_root.map(|root| root.join("Threadmark/settings.toml"))
}

#[cfg(test)]
mod tests {
    use super::{EntityExtractionBackend, Settings};

    #[test]
    fn reads_optional_theme() {
        assert_eq!(Settings::default().theme, None);
        let settings = Settings::parse("theme = 'nord'\n[entity_extraction]", "settings.toml")
            .expect("valid settings");
        assert_eq!(settings.theme.as_deref(), Some("nord"));
    }

    #[test]
    fn defaults_to_dictionary_without_model_assets() {
        let settings = Settings::default();

        assert_eq!(
            settings.entity_extraction.backend,
            EntityExtractionBackend::Dictionary
        );
        assert!(settings.entity_extraction.model_path.is_none());
        assert!(settings.validate().is_ok());
    }

    #[test]
    fn parses_gliner_settings_and_relative_paths() {
        let settings = Settings::parse(
            r#"
[entity_extraction]
backend = "gliner"
model_path = "models/model.onnx"
tokenizer_path = "models/tokenizer.json"
labels = ["person", "place"]
minimum_confidence = 0.65
"#,
            "settings.toml",
        )
        .expect("parse settings");

        assert_eq!(
            settings.entity_extraction.backend,
            EntityExtractionBackend::Gliner
        );
        assert_eq!(settings.entity_extraction.minimum_confidence, 0.65);
        assert_eq!(settings.entity_extraction.labels, ["person", "place"]);
    }

    #[test]
    fn rejects_a_gliner_backend_without_model_paths() {
        let result = Settings::parse("[entity_extraction]\nbackend = 'gliner'\n", "settings.toml");

        assert!(result.is_err());
    }

    #[test]
    fn rejects_confidence_threshold_outside_range() {
        let result = Settings::parse(
            "[entity_extraction]\nminimum_confidence = 1.5\n",
            "settings.toml",
        );

        assert!(result.is_err());
    }

    #[test]
    fn gliner_requires_tokenizer_and_nonempty_labels() {
        let base = "[entity_extraction]\nbackend='gliner'\nmodel_path='model.onnx'\n";
        for (extra, field) in [
            ("", "tokenizer_path"),
            ("tokenizer_path='tokens.json'\nlabels=[]", "labels"),
        ] {
            let error = Settings::parse(&format!("{base}{extra}"), "settings.toml").unwrap_err();
            assert!(error.to_string().contains(field), "{error}");
        }
    }

    #[test]
    fn malformed_settings_identify_the_source() {
        let error = Settings::parse("[broken", "novel.toml").unwrap_err();
        assert!(error.to_string().contains("novel.toml"), "{error}");
    }
}
