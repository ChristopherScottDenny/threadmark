use super::{vault_io, VaultState};
use harper_core::{
    linting::{LintGroup, LintKind, Suggestion},
    spell::FstDictionary,
    Dialect, Document,
};
use std::{
    collections::HashSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};

#[derive(serde::Serialize)]
pub struct Diagnostic {
    start: usize,
    end: usize,
    category: String,
    rule: String,
    message: String,
    replacements: Vec<String>,
}

#[derive(Default)]
pub struct Proofing {
    engine: Mutex<Option<(Dialect, LintGroup)>>,
    ignored: Mutex<HashSet<String>>,
}

fn dictionary(root: &Path) -> Result<PathBuf, String> {
    let dir = root.join(".threadmark");
    if dir.canonicalize().ok().as_ref() != Some(&dir) {
        return Err("Invalid vault settings directory".into());
    }
    let file = dir.join("dictionary.txt");
    if file.is_symlink() {
        return Err("Dictionary cannot be a link".into());
    }
    Ok(file)
}

fn words(path: &Path) -> Result<String, String> {
    match fs::read_to_string(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        result => result.map_err(|e| e.to_string()),
    }
}

#[tauri::command]
pub async fn add_to_dictionary(
    state: tauri::State<'_, VaultState>,
    word: String,
) -> Result<(), String> {
    vault_io(&state, move |state| {
        if word.is_empty() || word.contains(char::is_whitespace) {
            return Err("Select a single word".into());
        }
        let guard = state.lock().map_err(|e| e.to_string())?;
        let root = &guard.as_ref().ok_or("Open a vault first")?.root;
        super::vaults::validate(root)?;
        fs::create_dir_all(root.join(".threadmark")).map_err(|e| e.to_string())?;
        let path = dictionary(root)?;
        let previous = words(&path)?;
        if previous.lines().any(|line| line == word) {
            return Ok(());
        }
        let mut file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .map_err(|e| e.to_string())?;
        let prefix = if previous.is_empty() || previous.ends_with('\n') {
            ""
        } else {
            "\n"
        };
        writeln!(file, "{prefix}{word}").map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub fn ignore_lint(
    proof: tauri::State<'_, std::sync::Arc<Proofing>>,
    rule: String,
) -> Result<(), String> {
    proof
        .ignored
        .lock()
        .map_err(|e| e.to_string())?
        .insert(rule);
    Ok(())
}

fn check(
    engine: &mut LintGroup,
    text: &str,
    allowed: &HashSet<String>,
    ignored: &HashSet<String>,
) -> Vec<Diagnostic> {
    let chars: Vec<_> = text.chars().collect();
    let mut offsets = vec![0];
    for c in &chars {
        offsets.push(offsets.last().copied().unwrap_or_default() + c.len_utf16());
    }
    let mut result = Vec::new();
    for (rule, lints) in engine.organized_lints(&Document::new_plain_english_curated(text)) {
        if ignored.contains(&rule) {
            continue;
        }
        for lint in lints {
            let span = lint.span;
            let Some(slice) = chars.get(span.start..span.end) else {
                continue;
            };
            let original: String = slice.iter().collect();
            if lint.lint_kind == LintKind::Spelling && allowed.contains(&original.to_lowercase()) {
                continue;
            }
            result.push(Diagnostic {
                start: offsets[span.start],
                end: offsets[span.end],
                category: format!("{:?}", lint.lint_kind),
                rule: rule.clone(),
                message: lint.message,
                replacements: lint
                    .suggestions
                    .into_iter()
                    .map(|s| match s {
                        Suggestion::ReplaceWith(v) => v.into_iter().collect(),
                        Suggestion::InsertAfter(v) => {
                            original.clone() + &v.into_iter().collect::<String>()
                        }
                        Suggestion::Remove => String::new(),
                    })
                    .collect(),
            })
        }
    }
    result
}

#[tauri::command]
pub async fn lint_range(
    state: tauri::State<'_, VaultState>,
    proof: tauri::State<'_, std::sync::Arc<Proofing>>,
    blocks: Vec<String>,
    dialect: String,
    names: Vec<String>,
) -> Result<Vec<Vec<Diagnostic>>, String> {
    let proof = proof.inner().clone();
    vault_io(&state, move |state| {
        let root = state
            .lock()
            .map_err(|e| e.to_string())?
            .as_ref()
            .map(|v| v.root.clone());
        let mut terms = names;
        if let Some(root) = root.filter(|p| p.join(".threadmark").exists()) {
            terms.push(words(&dictionary(&root)?)?)
        }
        let allowed = terms
            .iter()
            .flat_map(|s| s.split_whitespace())
            .map(str::to_lowercase)
            .collect();
        let dialect = match dialect.as_str() {
            "UK" => Dialect::British,
            "CA" => Dialect::Canadian,
            "AU" => Dialect::Australian,
            "IN" => Dialect::Indian,
            _ => Dialect::American,
        };
        let ignored = proof.ignored.lock().map_err(|e| e.to_string())?.clone();
        let mut slot = proof.engine.lock().map_err(|e| e.to_string())?;
        if slot.as_ref().is_some_and(|(d, _)| *d != dialect) {
            *slot = None
        }
        let (_, engine) = slot.get_or_insert_with(|| {
            (
                dialect,
                LintGroup::new_curated(FstDictionary::curated(), dialect),
            )
        });
        Ok(blocks
            .iter()
            .map(|s| check(engine, s, &allowed, &ignored))
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn lint_document(
    state: tauri::State<'_, VaultState>,
    proof: tauri::State<'_, std::sync::Arc<Proofing>>,
    text: String,
    dialect: String,
    names: Vec<String>,
) -> Result<Vec<Diagnostic>, String> {
    Ok(lint_range(state, proof, vec![text], dialect, names)
        .await?
        .pop()
        .unwrap_or_default())
}

#[test]
fn proofing_offsets_and_dictionary() {
    let mut engine = LintGroup::new_curated(FstDictionary::curated(), Dialect::American);
    let text = "😀 Zzqvornix walked home.";
    let ignored = HashSet::new();
    let before = check(&mut engine, text, &HashSet::new(), &ignored);
    assert!(before
        .iter()
        .any(|d| d.category == "Spelling" && d.start == 3 && d.end == 12));
    let after = check(
        &mut engine,
        text,
        &HashSet::from(["zzqvornix".into()]),
        &ignored,
    );
    assert!(!after
        .iter()
        .any(|d| d.category == "Spelling" && d.start == 3));
}
