//! User-authored entity corrections stored in Markdown frontmatter.
//!
//! Any document may carry an `entities:` list:
//!
//! ```yaml
//! entities:
//!   - name: "[[Elena Rostova]]"   # required; identifies the entity (normalized)
//!     type: person                # optional built-in entity kind
//!     display_name: Elena Rostova # optional
//!     canonical_name: Elena R.    # optional; renames the entity's canonical key
//!     aliases: [Elena, Rostova]   # optional
//! ```
//!
//! Corrections are global to the vault. Threadmark never writes this block.

use saphyr::{ScalarOwned as Scalar, YamlOwned as Yaml};
use serde::{Deserialize, Serialize};

use crate::entity::EntityKind;
use crate::error::{Result, ThreadmarkError};
use crate::parser::{
    frontmatter_field, name_from_reference, optional_string, optional_strings, split_frontmatter,
};

/// A single user correction for one entity.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct EntityCorrection {
    /// Name identifying the entity (`[[ ]]` stripped); compared by normalized key.
    pub name: String,
    /// Corrected entity kind.
    pub kind: Option<EntityKind>,
    /// Corrected display name.
    pub display_name: Option<String>,
    /// Corrected canonical name (replaces the identifying key).
    pub canonical_name: Option<String>,
    /// Additional names that resolve to this entity.
    pub aliases: Vec<String>,
}

/// Parses the `entities:` correction block of a document.
///
/// Returns an empty list when the block is absent. Malformed entries are parse
/// errors.
pub fn parse_corrections(markdown: &str) -> Result<Vec<EntityCorrection>> {
    let (metadata, _) = split_frontmatter(markdown)?;
    let Some(metadata) = metadata else {
        return Ok(Vec::new());
    };
    let entries = match frontmatter_field(&metadata, "entities") {
        None | Some(Yaml::Value(Scalar::Null)) => return Ok(Vec::new()),
        Some(Yaml::Sequence(entries)) => entries,
        Some(_) => {
            return Err(ThreadmarkError::Parse(
                "frontmatter field 'entities' must be a list".into(),
            ))
        }
    };
    entries.iter().map(parse_entry).collect()
}

fn parse_entry(entry: &Yaml) -> Result<EntityCorrection> {
    if !matches!(entry, Yaml::Mapping(_)) {
        return Err(ThreadmarkError::Parse(
            "each 'entities' entry must be a mapping".into(),
        ));
    }
    let name = optional_string(entry, "name")?
        .as_deref()
        .and_then(name_from_reference)
        .ok_or_else(|| ThreadmarkError::Parse("'entities' entry requires a 'name'".into()))?;
    let kind = match optional_string(entry, "type")? {
        None => None,
        Some(id) => Some(EntityKind::from_id(&id).ok_or_else(|| {
            ThreadmarkError::Parse(format!("invalid entity type '{id}' for '{name}'"))
        })?),
    };
    Ok(EntityCorrection {
        name,
        kind,
        display_name: non_blank(optional_string(entry, "display_name")?),
        canonical_name: optional_string(entry, "canonical_name")?
            .as_deref()
            .and_then(name_from_reference),
        aliases: optional_strings(entry, "aliases")?
            .unwrap_or_default()
            .iter()
            .filter_map(|alias| name_from_reference(alias))
            .collect(),
    })
}

fn non_blank(value: Option<String>) -> Option<String> {
    value
        .map(|text| text.trim().to_owned())
        .filter(|text| !text.is_empty())
}

/// The corrected property in dispute.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum ConflictField {
    /// Entity kind.
    Kind,
    /// Display name.
    DisplayName,
    /// Canonical name.
    CanonicalName,
    /// An alias claimed by several entities.
    Alias,
}

impl ConflictField {
    /// Stable identifier used in the cache.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Kind => "kind",
            Self::DisplayName => "display_name",
            Self::CanonicalName => "canonical_name",
            Self::Alias => "alias",
        }
    }
}

/// One document's claim in a conflict.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct ConflictClaim {
    /// Relative path of the claiming document, or `(discovered)`.
    pub path: String,
    /// The claimed value.
    pub value: String,
}

/// Conflicting corrections for one entity; unresolved fields keep discovered values.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct ResolutionConflict {
    /// Canonical key of the affected entity (or alias key for alias conflicts).
    pub entity: String,
    /// The disputed property.
    pub field: ConflictField,
    /// All claims, sorted by path then value.
    pub claims: Vec<ConflictClaim>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_corrections() {
        let doc = "---\nentities:\n  - name: \"[[Elena Rostova]]\"\n    type: person\n    display_name: Elena\n    aliases: [Lena, \"[[E. R.]]\"]\n---\nbody";
        let parsed = parse_corrections(doc).unwrap();
        assert_eq!(
            parsed,
            [EntityCorrection {
                name: "Elena Rostova".into(),
                kind: Some(EntityKind::Person),
                display_name: Some("Elena".into()),
                canonical_name: None,
                aliases: vec!["Lena".into(), "E. R.".into()],
            }]
        );
    }

    #[test]
    fn absent_block_is_empty_and_bad_entries_error() {
        assert!(parse_corrections("no frontmatter").unwrap().is_empty());
        assert!(parse_corrections("---\ntitle: x\n---\n")
            .unwrap()
            .is_empty());
        assert!(parse_corrections("---\nentities: x\n---\n").is_err());
        assert!(parse_corrections("---\nentities:\n  - type: person\n---\n").is_err());
        assert!(parse_corrections("---\nentities:\n  - {name: A, type: wizard}\n---\n").is_err());
    }
}
