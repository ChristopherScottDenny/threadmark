//! Shared offline proofing. Offsets are UTF-16 units within the supplied text.
pub use harper_core::Dialect;
use harper_core::{
    linting::{LintGroup, LintKind, Suggestion},
    Document,
};
use std::collections::HashSet;

/// Map the desktop and CLI English variants to Harper dialects.
pub fn dialect(code: &str) -> Dialect {
    match code {
        "UK" => Dialect::British,
        "CA" => Dialect::Canadian,
        "AU" => Dialect::Australian,
        "IN" => Dialect::Indian,
        _ => Dialect::American,
    }
}

#[derive(serde::Serialize)]
/// A suggestion for a span of visible text.
pub struct Diagnostic {
    /// Inclusive UTF-16 offset.
    pub start: usize,
    /// Exclusive UTF-16 offset.
    pub end: usize,
    /// Harper lint category.
    pub category: String,
    /// Harper rule identifier.
    pub rule: String,
    /// Description of the finding.
    pub message: String,
    /// Suggested replacement strings.
    pub replacements: Vec<String>,
}

/// Check a visible block with the caller’s dictionary and ignored rules.
pub fn check(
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

#[derive(serde::Serialize)]
/// A located chapter diagnostic.
pub struct Finding {
    /// Vault-relative chapter path.
    pub path: String,
    /// Zero-based visible text block.
    pub paragraph: usize,
    /// Text against which offsets apply.
    pub text: String,
    #[serde(flatten)]
    /// Suggestion in this block.
    pub diagnostic: Diagnostic,
}

/// Proofread visible chapter paragraphs using corrected names and the local dictionary.
pub fn lint(
    root: &std::path::Path,
    dialect: harper_core::Dialect,
) -> crate::error::Result<Vec<Finding>> {
    use crate::error::ThreadmarkError;
    use harper_core::spell::FstDictionary;
    let (snapshot, errors) = crate::index::rebuild::inspect(root, false)?;
    if let Some(e) = errors.first() {
        return Err(ThreadmarkError::Parse(format!("{}: {}", e.path, e.message)));
    }
    let dir = root.join(".threadmark");
    let path = dir.join("dictionary.txt");
    if dir.is_symlink() || path.is_symlink() {
        return Err(ThreadmarkError::Parse("Linked dictionary path".into()));
    }
    let dictionary = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.into()),
    };
    let mut allowed: HashSet<_> = dictionary
        .split_whitespace()
        .map(str::to_lowercase)
        .collect();
    for entity in snapshot.entities {
        for name in
            std::iter::once(&entity.display_name).chain(entity.aliases.iter().map(|a| &a.display))
        {
            allowed.extend(name.split_whitespace().map(str::to_lowercase));
        }
    }
    let mut engine = LintGroup::new_curated(FstDictionary::curated(), dialect);
    let mut findings = vec![];
    let ignored = HashSet::new();
    for doc in snapshot
        .documents
        .into_iter()
        .filter(|d| d.path.starts_with("Chapters/"))
    {
        for (paragraph, text) in doc.paragraphs.iter().enumerate() {
            for diagnostic in check(&mut engine, text, &allowed, &ignored) {
                findings.push(Finding {
                    path: doc.path.clone(),
                    paragraph,
                    text: text.clone(),
                    diagnostic,
                });
            }
        }
    }
    findings.sort_by(|a, b| {
        (&a.path, a.paragraph, a.diagnostic.start, &a.diagnostic.rule).cmp(&(
            &b.path,
            b.paragraph,
            b.diagnostic.start,
            &b.diagnostic.rule,
        ))
    });
    Ok(findings)
}

#[cfg(test)]
mod tests {
    use super::*;
    use harper_core::{spell::FstDictionary, Dialect};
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
}
