use super::{analysis, read_file, read_vault, vault_io, VaultFile, VaultSnapshot, VaultState};
use std::{fs, io::Write};
use threadmark_core::normalize::normalize_link;

#[tauri::command]
pub(super) async fn create_sheet(
    state: tauri::State<'_, VaultState>,
    name: String,
    kind: String,
    aliases: Vec<String>,
) -> Result<VaultFile, String> {
    vault_io(&state, move |state| {
        let mut guard = state.lock().map_err(|_| "Vault unavailable")?;
        append(
            guard.as_mut().ok_or("Open a vault first")?,
            name.trim(),
            &kind,
            &aliases,
        )
    })
    .await
}

fn append(
    vault: &mut VaultSnapshot,
    name: &str,
    kind: &str,
    aliases: &[String],
) -> Result<VaultFile, String> {
    let folder = match kind {
        "person" => "Characters",
        "place" => "Places",
        "object" => "Items",
        _ => return Err("Choose a character, place or item".into()),
    };
    // Windows reserves these device names even with an extension.
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ["COM", "LPT"].iter().any(|prefix| {
            stem.strip_prefix(prefix)
                .is_some_and(|n| n.chars().count() == 1 && "123456789¹²³".contains(n))
        });
    if reserved
        || name.is_empty()
        || name.len() > 200
        || name.starts_with('.')
        || name.ends_with('.')
        || name
            .chars()
            .any(|c| c.is_control() || r#"/\:*?"<>|[]"#.contains(c) || c == '#')
    {
        return Err("Choose a name that can be used as a filename and wikilink".into());
    }
    super::vaults::validate(&vault.root)?;
    let disk = read_vault(&vault.root)?;
    let catalog = analysis::catalog(&disk.files);
    let mut keys = std::collections::BTreeSet::from([normalize_link(name)]);
    let aliases: Vec<_> = aliases.iter().map(|alias| alias.trim()).collect();
    for alias in &aliases {
        if alias.is_empty() || alias.chars().any(|c| c.is_control() || "[]|#".contains(c)) {
            return Err("Enter a valid wikilink name for each alias".into());
        }
        if !keys.insert(normalize_link(alias)) {
            return Err("Each alias must be distinct from the name and other aliases".into());
        }
    }
    if catalog.iter().any(|e| {
        keys.contains(&e.canonical_name) || e.aliases.iter().any(|a| keys.contains(&a.key))
    }) {
        return Err("A sheet already uses this name or alias".into());
    }
    let path = format!("StoryBible/{folder}/{name}.md");
    let dir = vault.root.join("StoryBible").join(folder);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let title = serde_json::to_string(name).map_err(|e| e.to_string())?;
    let aliases = if aliases.is_empty() {
        String::new()
    } else {
        let list = serde_json::to_string(&aliases).map_err(|e| e.to_string())?;
        format!("\naliases: {list}")
    };
    let body = super::templates::render(&vault.root, kind, name)?;
    let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    let id = uuid::Uuid::new_v4();
    writeln!(
        tmp,
        "---\nid: {id}\ntitle: {title}\ntype: {kind}{aliases}\n---"
    )
    .map_err(|e| e.to_string())?;
    tmp.write_all(body.as_bytes()).map_err(|e| e.to_string())?;
    let destination = vault.root.join(&path);
    tmp.persist_noclobber(&destination)
        .map_err(|e| e.to_string())?;
    let file = read_file(destination, path)?;
    vault.files.push(file.clone());
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn item_in_existing_vault() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        fs::create_dir(tmp.path().join("Chapters"))?;
        let mut vault = read_vault(tmp.path())?;
        let item = append(&mut vault, "Silver Compass", "object", &["Needle".into()])?;
        assert_eq!(item.path, "StoryBible/Items/Silver Compass.md");
        assert!(item.original.contains("type: object"));
        uuid::Uuid::parse_str(item.navigation.id.as_deref().ok_or("missing sheet id")?)?;
        let mut reopened = read_vault(tmp.path())?;
        assert_eq!(reopened.files[0].path, item.path);
        assert!(append(&mut reopened, "Needle", "person", &[]).is_err());
        Ok(())
    }

    #[test]
    fn aliases_round_trip_and_conflicts_create_no_files() -> Result<(), Box<dyn std::error::Error>>
    {
        let tmp = tempfile::tempdir()?;
        fs::create_dir(tmp.path().join("Chapters"))?;
        let mut vault = read_vault(tmp.path())?;
        let aliases = [" Ada ".into(), "Countess: Lovelace".into(), "true".into()];
        let sheet = append(&mut vault, "Ada Lovelace", "person", &aliases)?;
        let metadata = threadmark_core::parser::parse_entity_frontmatter(&sheet.original)?
            .expect("frontmatter");
        assert_eq!(
            metadata.aliases,
            Some(vec![
                "Ada".into(),
                "Countess: Lovelace".into(),
                "true".into()
            ])
        );
        for bad in [
            vec!["ada"],
            vec!["Ada Lovelace"],
            vec!["Port"],
            vec!["A", "a"],
            vec!["a|b"],
            vec![" "],
        ] {
            let values = bad.into_iter().map(String::from).collect::<Vec<_>>();
            assert!(append(&mut vault, "Port", "place", &values).is_err());
        }
        assert_eq!(read_vault(tmp.path())?.files.len(), 1);
        Ok(())
    }

    #[test]
    fn sheets_preserve_titles_and_never_replace_files() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        fs::create_dir(tmp.path().join("Chapters"))?;
        let mut vault = read_vault(tmp.path())?;
        let place = append(&mut vault, "São Paulo", "place", &[])?;
        assert_eq!(place.navigation.title.as_deref(), Some("São Paulo"));
        assert!(!place.frontmatter.contains("aliases:"));
        assert_eq!(place.path, "StoryBible/Places/São Paulo.md");
        assert!(append(&mut vault, "são paulo", "person", &[]).is_err());
        assert!(append(&mut vault, "con.txt", "place", &[]).is_err());
        assert!(append(&mut vault, "LPT1", "person", &[]).is_err());
        assert!(append(&mut vault, "../escape", "place", &[]).is_err());
        assert!(append(&mut vault, "Mira", "other", &[]).is_err());
        let person = append(&mut vault, "Mira", "person", &[])?;
        fs::write(
            &person.disk_path,
            "---\ntitle: Mary\naliases: [M]\n---\nNotes",
        )?;
        assert!(append(&mut vault, "M", "person", &[]).is_err());
        assert!(append(&mut vault, "Mira", "person", &[]).is_err());
        assert!(fs::read_to_string(person.disk_path)?.ends_with("Notes"));
        assert_eq!(vault.files.len(), 2);
        Ok(())
    }
}
