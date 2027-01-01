use threadmark_core::health::{self, Catalog, Field, Preferences, Report};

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
