//! Shared desktop preferences and portable per-vault overrides.
use crate::{
    error::{Result, ThreadmarkError},
    health::Preferences,
    settings::Settings,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use toml_edit::{DocumentMut, Item, Table};

fn invalid(reason: impl ToString) -> ThreadmarkError {
    ThreadmarkError::Parse(reason.to_string())
}

/// Edit one key, or remove a category to restore inheritance.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Edit {
    /// TOML table.
    pub section: String,
    /// Omit to reset the entire section.
    pub key: Option<String>,
    /// Omit to remove this override.
    pub value: Option<Value>,
}

/// A validated view of the two settings files.
#[derive(Serialize)]
pub struct Snapshot {
    /// Application defaults including user edits.
    pub application: Value,
    /// Values after applying overrides.
    pub effective: Value,
    /// Explicit vault fields, without inherited values.
    pub overrides: Value,
}

fn defaults() -> Value {
    json!({
        "chapter_health":Preferences::default(),
        "proofreading":{"language":"off"},
        "writing":{"typewriter":false,"focus_highlight":"none"},
        "appearance":{"theme":"default","font":"Literata","font_size":20,"line_height":1.65,"line_width":68},
        "analysis":{"delay_ms":1000},
        "layout":{"explorer_width":256,"explorer":"icons"}
    })
}

fn validate(v: &Value) -> Result<()> {
    for (table, key, values) in [
        (
            "proofreading",
            "language",
            &["off", "US", "UK", "CA", "AU", "IN"][..],
        ),
        (
            "appearance",
            "theme",
            &[
                "default",
                "dark",
                "light",
                "nord-light",
                "nord-dark",
                "nord",
            ],
        ),
        (
            "appearance",
            "font",
            &["Literata", "Lora", "Inter", "JetBrains Mono"],
        ),
        (
            "writing",
            "focus_highlight",
            &["none", "sentence", "paragraph", "line"],
        ),
        ("layout", "explorer", &["expanded", "hidden", "icons"]),
    ] {
        if !v[table][key].as_str().is_some_and(|s| values.contains(&s)) {
            return Err(invalid(format!("Invalid {table}.{key}")));
        }
    }
    for (table, key, min, max) in [
        ("appearance", "font_size", 14, 24),
        ("appearance", "line_width", 60, 80),
        ("layout", "explorer_width", 180, 420),
    ] {
        if !v[table][key]
            .as_i64()
            .is_some_and(|n| (min..=max).contains(&n))
        {
            return Err(invalid(format!(
                "Invalid {table}.{key}, expected {min}–{max}"
            )));
        }
    }
    if !v["appearance"]["line_height"]
        .as_f64()
        .is_some_and(|n| (1.5..=2.0).contains(&n))
    {
        return Err(invalid("Expected appearance.line_height between 1.5 and 2"));
    }
    if !v["writing"]["typewriter"].is_boolean() {
        return Err(invalid("Expected a boolean for writing.typewriter"));
    }
    if !matches!(
        v["analysis"]["delay_ms"].as_u64(),
        Some(0 | 500 | 1000 | 2000)
    ) {
        return Err(invalid("Invalid analysis.delay_ms"));
    }
    Ok(())
}

fn portable(section: &str) -> bool {
    matches!(section, "chapter_health" | "proofreading")
}
fn merge(base: &mut Value, patch: &Value, vault: bool) -> Result<()> {
    for (section, fields) in patch
        .as_object()
        .ok_or_else(|| invalid("Expected settings tables"))?
    {
        if vault && !portable(section) {
            return Err(invalid(format!("Vault cannot override {section}")));
        }
        if base.get(section).is_none() {
            continue;
        }
        for (key, value) in fields
            .as_object()
            .ok_or_else(|| invalid(format!("Expected table [{section}]")))?
        {
            if base[section].get(key).is_none() {
                return Err(invalid(format!("Unknown preference {section}.{key}")));
            }
            base[section][key] = value.clone();
        }
    }
    validate(base)?;
    // The same set semantics apply to the desktop check count and CLI report.
    let health: Preferences =
        serde_json::from_value(base["chapter_health"].clone()).map_err(invalid)?;
    base["chapter_health"] = json!(health);
    Ok(())
}

fn read(path: &Path) -> Result<Option<String>> {
    if path.is_symlink() {
        return Err(invalid(format!("Linked settings file {}", path.display())));
    }
    if path.try_exists()? && !path.is_file() {
        return Err(invalid(format!(
            "Expected regular settings file {}",
            path.display()
        )));
    }
    match fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(source) => Err(ThreadmarkError::IoAt {
            path: path.into(),
            source,
        }),
    }
}

/// Locate the vault settings, refusing redirected metadata directories.
pub fn vault_path(root: &Path) -> Result<PathBuf> {
    let dir = root.join(".threadmark");
    if dir.is_symlink() || root.is_symlink() {
        return Err(invalid("Linked vault settings directory"));
    }
    Ok(dir.join("settings.toml"))
}

fn parse(text: &str, path: &Path, vault: bool) -> Result<Value> {
    if !vault {
        Settings::parse(text, path)?;
    }
    let map = toml::from_str::<toml::Table>(text)
        .map_err(|e| invalid(format!("{}: {e}", path.display())))?;
    serde_json::to_value(map).map_err(invalid)
}

fn legacy(path: &Path) -> Result<Option<Value>> {
    let old = path.with_extension("health.json");
    read(&old)?
        .map(|s| {
            serde_json::from_str::<Preferences>(&s)
                .map(|p| json!(p))
                .map_err(|e| invalid(format!("{}: {e}", old.display())))
        })
        .transpose()
}

/// Resolve both layers without writing anything, including for CLI inspection.
pub fn load(app: &Path, root: Option<&Path>) -> Result<Snapshot> {
    let mut application = defaults();
    let user = parse(&read(app)?.unwrap_or_default(), app, false)?;
    if user.get("chapter_health").is_none() && user.get("health_migrated").is_none() {
        if let Some(old) = legacy(app)? {
            application["chapter_health"] = old;
        }
    }
    merge(&mut application, &user, false)
        .map_err(|e| invalid(format!("{}: {e}", app.display())))?;
    let mut effective = application.clone();
    let mut overrides = json!({});
    if let Some(root) = root {
        let path = vault_path(root)?;
        overrides = parse(&read(&path)?.unwrap_or_default(), &path, true)?;
        merge(&mut effective, &overrides, true)
            .map_err(|e| invalid(format!("{}: {e}", path.display())))?;
    }
    Ok(Snapshot {
        application,
        effective,
        overrides,
    })
}

/// Read effective preferences using the normal application configuration path.
pub fn resolved(root: Option<&Path>) -> Result<Snapshot> {
    load(
        &crate::settings::default_settings_path()
            .ok_or_else(|| invalid("Missing settings path"))?,
        root,
    )
}

fn write_value(doc: &mut DocumentMut, section: &str, key: &str, value: &Value) -> Result<()> {
    let field = doc
        .entry(section)
        .or_insert(Item::Table(Table::new()))
        .as_table_like_mut()
        .ok_or_else(|| invalid("Expected settings section"))?;
    let mut new = value
        .to_string()
        .parse::<toml_edit::Value>()
        .map_err(invalid)?;
    if let Some(old) = field.get(key).and_then(Item::as_value) {
        *new.decor_mut() = old.decor().clone()
    }
    field.insert(key, Item::Value(new));
    Ok(())
}

fn commit(path: &Path, before: Option<&str>, doc: &DocumentMut, vault: bool) -> Result<()> {
    let text = doc.to_string();
    let next = parse(&text, path, vault)?;
    merge(&mut defaults(), &next, vault)?;
    if before == Some(text.as_str()) {
        return Ok(());
    }
    let dir = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(dir)?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    tmp.write_all(text.as_bytes())?;
    tmp.as_file().sync_all()?;
    if read(path)?.as_deref() != before {
        return Err(invalid("Settings changed on disk. Retry the change."));
    }
    if before.is_some() {
        tmp.persist(path).map_err(|e| e.error)?;
    } else {
        tmp.persist_noclobber(path).map_err(|e| e.error)?;
    }
    Ok(())
}

/// Import earlier desktop values only where TOML has no explicit choice.
pub fn migrate(path: &Path, stored: &Value) -> Result<()> {
    let original = read(path)?;
    let mut doc = original
        .as_deref()
        .unwrap_or_default()
        .parse::<DocumentMut>()
        .map_err(invalid)?;
    let mut changed = false;
    if !doc.contains_key("health_migrated") && !doc.contains_key("chapter_health") {
        if let Some(old) = legacy(path)? {
            for key in ["enabled", "checks"] {
                write_value(&mut doc, "chapter_health", key, &old[key])?;
            }
            doc["health_migrated"] = toml_edit::value(true);
            changed = true;
        }
    }
    let schema = defaults();
    for (section, fields) in stored
        .as_object()
        .ok_or_else(|| invalid("Invalid legacy preferences"))?
    {
        if schema.get(section).is_none() || section == "chapter_health" {
            continue;
        }
        for (key, value) in fields
            .as_object()
            .ok_or_else(|| invalid("Invalid preference group"))?
        {
            if schema[section].get(key).is_some()
                && doc.get(section).and_then(|t| t.get(key)).is_none()
            {
                // A damaged WebView entry must not prevent opening a valid settings file.
                let mut candidate = schema.clone();
                candidate[section][key] = value.clone();
                if validate(&candidate).is_err() {
                    continue;
                }
                write_value(&mut doc, section, key, value)?;
                changed = true;
            }
        }
    }
    if changed {
        commit(path, original.as_deref(), &doc, false)?
    }
    Ok(())
}

/// Apply a validated patch atomically, retaining unrelated tables and comments.
pub fn edit(path: &Path, vault: bool, edit: &Edit) -> Result<()> {
    let schema = defaults();
    let section = &edit.section;
    if (vault && !portable(section)) || schema.get(section).is_none() {
        return Err(invalid("Unsupported settings section"));
    }
    let original = read(path)?;
    let mut doc = original
        .as_deref()
        .unwrap_or_default()
        .parse::<DocumentMut>()
        .map_err(invalid)?;
    if !vault && section == "chapter_health" {
        doc["health_migrated"] = toml_edit::value(true);
    }
    if let Some(key) = &edit.key {
        if schema[section].get(key).is_none() {
            return Err(invalid("Unknown setting"));
        }
        if let Some(value) = &edit.value {
            write_value(&mut doc, section, key, value)?;
        } else if let Some(table) = doc.get_mut(section).and_then(Item::as_table_like_mut) {
            table.remove(key);
        }
    } else {
        doc.remove(section);
    }
    commit(path, original.as_deref(), &doc, vault)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migration_skips_invalid_local_values_and_preserves_explicit_toml() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let app = dir.path().join("settings.toml");
        fs::write(&app, "[chapter_health]\nchecks=['title','title']")?;
        migrate(
            &app,
            &json!({"layout":{"explorer_width":0},"writing":{"typewriter":true}}),
        )?;
        let snapshot = load(&app, None)?;
        assert_eq!(snapshot.effective["layout"], defaults()["layout"]);
        assert_eq!(snapshot.effective["writing"]["typewriter"], true);
        assert_eq!(
            snapshot.effective["chapter_health"]["checks"],
            json!(["title"])
        );
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn linked_vault_file_cannot_redirect_edits() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let file = vault_path(dir.path())?;
        fs::create_dir_all(dir.path().join(".threadmark"))?;
        let target = dir.path().join("other.toml");
        fs::write(&target, "# keep")?;
        std::os::unix::fs::symlink(&target, &file)?;
        assert!(edit(
            &file,
            true,
            &Edit {
                section: "proofreading".into(),
                key: None,
                value: None
            }
        )
        .is_err());
        assert_eq!(fs::read_to_string(target)?, "# keep");
        Ok(())
    }

    #[test]
    fn import_and_reset_do_not_resurrect_json() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let app = dir.path().join("settings.toml");
        let old = app.with_extension("health.json");
        let backup = r#"{"enabled":false,"checks":["summary","title"]}"#;
        fs::write(&old, backup)?;
        fs::write(&app, "[appearance]\nfont_size = 18 # keep\n")?;
        migrate(&app, &json!({"appearance":{"font_size":22}}))?;
        assert_eq!(
            load(&app, None)?.effective["chapter_health"]["enabled"],
            false
        );
        edit(
            &app,
            false,
            &Edit {
                section: "chapter_health".into(),
                key: None,
                value: None,
            },
        )?;
        migrate(&app, &json!({}))?;
        assert_eq!(
            load(&app, None)?.effective["chapter_health"],
            defaults()["chapter_health"]
        );
        assert!(fs::read_to_string(app)?.contains("18 # keep"));
        assert_eq!(fs::read_to_string(old)?, backup);
        Ok(())
    }

    #[test]
    fn overrides_inherit_and_invalid_edits_are_non_destructive() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let app = dir.path().join("settings.toml");
        let vault = vault_path(dir.path())?;
        fs::write(
            &app,
            "[chapter_health]\nenabled=false\n[proofreading]\nlanguage='UK'",
        )?;
        let mut patch = Edit {
            section: "chapter_health".into(),
            key: Some("checks".into()),
            value: Some(json!([])),
        };
        edit(&vault, true, &patch)?;
        let result = load(&app, Some(dir.path()))?;
        assert_eq!(
            result.effective["chapter_health"],
            json!({"enabled":false,"checks":[]})
        );
        assert_eq!(result.effective["proofreading"]["language"], "UK");
        let before = fs::read(&vault)?;
        patch.value = Some(json!(["invalid"]));
        assert!(edit(&vault, true, &patch).is_err());
        assert_eq!(fs::read(&vault)?, before);
        patch.value = None;
        edit(&vault, true, &patch)?;
        assert_eq!(load(&app, Some(dir.path()))?.effective, result.application);
        fs::write(&vault, "[appearance]\nfont_size=16")?;
        assert!(load(&app, Some(dir.path())).is_err());
        Ok(())
    }
}
