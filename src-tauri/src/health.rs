use threadmark_core::health::{self, Catalog, Field, Preferences, Report};

#[tauri::command]
pub(super) fn health_preferences(update: Option<Preferences>) -> Result<Preferences, String> {
    let Some(settings) = update else {
        return Preferences::load().map_err(|e| e.to_string());
    };
    let path = health::preferences_path().map_err(|e| e.to_string())?;
    save_preferences(&path, &settings)?;
    Ok(settings)
}

fn save_preferences(path: &std::path::Path, settings: &Preferences) -> Result<(), String> {
    let dir = path.parent().ok_or("Invalid settings path")?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    serde_json::to_writer_pretty(&mut tmp, settings).map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(serde::Deserialize)]
pub(super) struct Sheet {
    path: String,
    frontmatter: String,
}

fn markdown(header: &str) -> String {
    format!("---\n{}\n---\n", header.trim_end())
}

#[tauri::command]
pub(super) async fn chapter_health(
    preferences: Preferences,
    frontmatter: String,
    sheets: Vec<Sheet>,
) -> Result<Option<Report>, String> {
    let mut catalog = Catalog::default();
    if preferences.enabled && preferences.checks.contains(&Field::CharacterLinks) {
        for sheet in sheets {
            catalog
                .add(&sheet.path, &markdown(&sheet.frontmatter))
                .map_err(|e| format!("{}: {e}", sheet.path))?;
        }
    }
    health::evaluate(&preferences, &markdown(&frontmatter), &catalog).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_settings_survive_replacement() -> Result<(), Box<dyn std::error::Error>> {
        let temp = tempfile::tempdir()?;
        let path = temp.path().join("prefs/settings.health.json");
        let mut prefs = Preferences {
            enabled: true,
            checks: [Field::Location].into(),
        };
        save_preferences(&path, &prefs)?;
        prefs.enabled = false;
        save_preferences(&path, &prefs)?;
        let saved: Preferences = serde_json::from_slice(&std::fs::read(path)?)?;
        assert!(!saved.enabled);
        assert_eq!(saved.checks, prefs.checks);
        Ok(())
    }

    #[test]
    fn health_matches_live_aliases() -> Result<(), String> {
        let report = tauri::async_runtime::block_on(chapter_health(
            Preferences::default(),
            "title: Arrival\nstatus: draft\nsummary: First light\npov: '[[Countess]]'".into(),
            vec![Sheet {
                path: "StoryBible/Characters/ada.md".into(),
                frontmatter: "title: Ada\naliases: [Countess]".into(),
            }],
        ))?
        .ok_or("Missing report")?;
        assert_eq!(report.completed, 4);
        Ok(())
    }
}
