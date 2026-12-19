//! Entity kinds, the entity registry, and deterministic entity resolution.
//!
//! Resolution is pure: it takes already-extracted links and parsed corrections
//! and returns entities, resolved links, and correction conflicts. Input order
//! never affects the result; documents are processed in relative-path order.
//!
//! Rules:
//! - Every link creates an entity keyed by its normalized [`LinkKey`](crate::normalize::LinkKey) unless the
//!   key is a valid alias of a corrected entity.
//! - Corrections override discovered data. Conflicting corrections for the same
//!   field are reported and neither is applied.
//! - There is no fuzzy matching; only identical keys and declared aliases merge.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

use crate::corrections::{ConflictClaim, ConflictField, EntityCorrection, ResolutionConflict};
use crate::normalize::{normalize_link, LinkKey};
use crate::parser::{ExtractedLink, LinkOrigin};

/// Built-in entity kinds. More kinds may be added in future versions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[non_exhaustive]
pub enum EntityKind {
    /// A person or character.
    Person,
    /// A location.
    Place,
    /// A group, faction, or institution.
    Organization,
    /// A happening or occasion.
    Event,
    /// A physical thing.
    Object,
    /// An idea, theme, or abstract notion.
    Concept,
    /// Not yet classified (the default for discovered entities).
    Unknown,
}

impl EntityKind {
    /// Stable identifier used in frontmatter and the cache.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Person => "person",
            Self::Place => "place",
            Self::Organization => "organization",
            Self::Event => "event",
            Self::Object => "object",
            Self::Concept => "concept",
            Self::Unknown => "unknown",
        }
    }

    /// Parses a stable identifier (exact, lowercase).
    pub fn from_id(id: &str) -> Option<Self> {
        Some(match id {
            "person" => Self::Person,
            "place" => Self::Place,
            "organization" => Self::Organization,
            "event" => Self::Event,
            "object" => Self::Object,
            "concept" => Self::Concept,
            "unknown" => Self::Unknown,
            _ => return None,
        })
    }
}

/// Whether a value came from discovery or a user correction.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Source {
    /// Automatically discovered.
    Discovered,
    /// Set by a user correction.
    Correction,
}

impl Source {
    /// Stable identifier used in the cache.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Discovered => "discovered",
            Self::Correction => "correction",
        }
    }
}

/// An alternative name for an entity.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Alias {
    /// Normalized lookup key.
    pub key: LinkKey,
    /// Alias text as written.
    pub display: String,
}

/// A resolved entity.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entity {
    /// Identity assigned in canonical-name order (1-based, rebuild-scoped).
    pub id: u32,
    /// Canonical lookup key.
    pub canonical_name: LinkKey,
    /// Name for display.
    pub display_name: String,
    /// Entity kind.
    pub kind: EntityKind,
    /// Origin of [`Entity::kind`].
    pub kind_source: Source,
    /// Aliases sorted by key.
    pub aliases: Vec<Alias>,
}

/// A link resolved to an entity.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResolvedLink {
    /// Relative path of the source document.
    pub path: String,
    /// Target entity id.
    pub entity_id: u32,
    /// Link text as written.
    pub original_text: String,
    /// Where the link was found.
    pub origin: LinkOrigin,
    /// 1-based line for body links.
    pub line: Option<usize>,
}

/// Extracted data for one document.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DocumentInput {
    /// Relative path using `/` separators.
    pub path: String,
    /// Extracted links in extraction order.
    pub links: Vec<ExtractedLink>,
    /// The document's correction block.
    pub corrections: Vec<EntityCorrection>,
}

/// Output of [`resolve`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Resolution {
    /// Entities sorted by canonical name.
    pub entities: Vec<Entity>,
    /// Links in (path, extraction) order.
    pub links: Vec<ResolvedLink>,
    /// Correction conflicts, sorted.
    pub conflicts: Vec<ResolutionConflict>,
}

type Claims = BTreeMap<LinkKey, Vec<(String, String, String)>>;

/// Resolves links and corrections into entities. See the module docs.
pub fn resolve(documents: &[DocumentInput]) -> Resolution {
    let mut docs: Vec<&DocumentInput> = documents.iter().collect();
    docs.sort_by(|a, b| a.path.cmp(&b.path));

    let mut discovered: BTreeMap<LinkKey, String> = BTreeMap::new();
    let mut declared: BTreeMap<LinkKey, BTreeSet<String>> = BTreeMap::new();
    let mut kinds = Claims::new();
    let mut displays = Claims::new();
    let mut renames = Claims::new();
    let mut alias_claims: BTreeMap<LinkKey, Vec<(LinkKey, String, String)>> = BTreeMap::new();

    for doc in &docs {
        for link in &doc.links {
            let key = normalize_link(&link.target);
            if !key.is_empty() {
                discovered.entry(key).or_insert_with(|| link.target.clone());
            }
        }
        for correction in &doc.corrections {
            let key = normalize_link(&correction.name);
            if key.is_empty() {
                continue;
            }
            discovered
                .entry(key.clone())
                .or_insert_with(|| correction.name.clone());
            declared
                .entry(key.clone())
                .or_default()
                .insert(doc.path.clone());
            let claim = |claims: &mut Claims, value: &str, compare: String| {
                claims.entry(key.clone()).or_default().push((
                    doc.path.clone(),
                    value.to_owned(),
                    compare,
                ));
            };
            if let Some(kind) = correction.kind {
                claim(&mut kinds, kind.as_str(), kind.as_str().to_owned());
            }
            if let Some(display) = &correction.display_name {
                claim(&mut displays, display, display.clone());
            }
            if let Some(name) = &correction.canonical_name {
                claim(&mut renames, name, normalize_link(name).to_string());
            }
            for alias in &correction.aliases {
                let alias_key = normalize_link(alias);
                if !alias_key.is_empty() && alias_key != key {
                    alias_claims.entry(alias_key).or_default().push((
                        key.clone(),
                        doc.path.clone(),
                        alias.clone(),
                    ));
                }
            }
        }
    }

    let mut conflicts = Vec::new();
    let kind_of = settle(&kinds, ConflictField::Kind, &mut conflicts);
    let display_of = settle(&displays, ConflictField::DisplayName, &mut conflicts);
    let mut rename_of: BTreeMap<LinkKey, LinkKey> =
        settle(&renames, ConflictField::CanonicalName, &mut conflicts)
            .into_iter()
            .map(|key| {
                let target = normalize_link(&claim_text(&renames, &key));
                (key, target)
            })
            .collect();

    // Aliases: valid only if a single explicit entity claims them and no other
    // explicit entity already owns that name.
    let mut alias_owner: BTreeMap<LinkKey, (LinkKey, String)> = BTreeMap::new();
    for (alias_key, claimants) in &alias_claims {
        let owners: BTreeSet<&LinkKey> = claimants.iter().map(|(owner, _, _)| owner).collect();
        let other_declared = declared.contains_key(alias_key);
        if owners.len() == 1 && !other_declared {
            let (owner, _, display) = &claimants[0];
            alias_owner.insert(alias_key.clone(), (owner.clone(), display.clone()));
            continue;
        }
        let mut claims: Vec<ConflictClaim> = claimants
            .iter()
            .map(|(owner, path, _)| ConflictClaim {
                path: path.clone(),
                value: owner.to_string(),
            })
            .collect();
        if let Some(paths) = declared.get(alias_key) {
            claims.extend(paths.iter().map(|path| ConflictClaim {
                path: path.clone(),
                value: alias_key.to_string(),
            }));
        }
        conflicts.push(conflict(
            alias_key.to_string(),
            ConflictField::Alias,
            claims,
        ));
    }

    // Entity keys before renames: discovered keys that are not accepted aliases.
    let base_keys: BTreeSet<LinkKey> = discovered
        .keys()
        .filter(|key| !alias_owner.contains_key(*key))
        .cloned()
        .collect();

    // A rename is rejected when its target collides with any other name.
    let mut occupancy: BTreeMap<LinkKey, usize> = BTreeMap::new();
    for key in &base_keys {
        let target = rename_of.get(key).unwrap_or(key);
        *occupancy.entry(target.clone()).or_default() += 1;
    }
    for alias_key in alias_owner.keys() {
        *occupancy.entry(alias_key.clone()).or_default() += 1;
    }
    let rejected: Vec<LinkKey> = rename_of
        .iter()
        .filter(|(key, target)| key != target && occupancy[*target] > 1)
        .map(|(key, _)| key.clone())
        .collect();
    for key in rejected {
        let claims = renames[&key]
            .iter()
            .map(|(path, value, _)| ConflictClaim {
                path: path.clone(),
                value: value.clone(),
            })
            .collect();
        conflicts.push(conflict(
            key.to_string(),
            ConflictField::CanonicalName,
            claims,
        ));
        rename_of.remove(&key);
    }
    rename_of.retain(|key, target| key != target);

    // Build entities in canonical-name order.
    let mut final_key_of: BTreeMap<LinkKey, LinkKey> = BTreeMap::new();
    for key in &base_keys {
        final_key_of.insert(key.clone(), rename_of.get(key).unwrap_or(key).clone());
    }
    let mut entities_by_key: BTreeMap<LinkKey, Entity> = BTreeMap::new();
    for key in &base_keys {
        let final_key = final_key_of[key].clone();
        let renamed = &final_key != key;
        let display_name = display_of
            .contains(key)
            .then(|| claim_text(&displays, key))
            .or_else(|| renamed.then(|| claim_text(&renames, key)))
            .unwrap_or_else(|| discovered[key].clone());
        let (kind, kind_source) = match kind_of.contains(key).then_some(()) {
            Some(()) => (
                EntityKind::from_id(&claim_text(&kinds, key)).unwrap_or(EntityKind::Unknown),
                Source::Correction,
            ),
            None => (EntityKind::Unknown, Source::Discovered),
        };
        let mut aliases: BTreeMap<LinkKey, String> = BTreeMap::new();
        if renamed {
            aliases.insert(key.clone(), discovered[key].clone());
        }
        for (alias_key, (owner, display)) in &alias_owner {
            if owner == key {
                aliases
                    .entry(alias_key.clone())
                    .or_insert_with(|| display.clone());
            }
        }
        entities_by_key.insert(
            final_key.clone(),
            Entity {
                id: 0,
                canonical_name: final_key,
                display_name,
                kind,
                kind_source,
                aliases: aliases
                    .into_iter()
                    .map(|(key, display)| Alias { key, display })
                    .collect(),
            },
        );
    }
    let mut entities: Vec<Entity> = entities_by_key.into_values().collect();
    for (index, entity) in entities.iter_mut().enumerate() {
        entity.id = index as u32 + 1;
    }

    let mut lookup: BTreeMap<LinkKey, u32> = BTreeMap::new();
    for entity in &entities {
        lookup.insert(entity.canonical_name.clone(), entity.id);
        for alias in &entity.aliases {
            lookup.insert(alias.key.clone(), entity.id);
        }
    }

    let mut links = Vec::new();
    for doc in &docs {
        for link in &doc.links {
            let key = normalize_link(&link.target);
            if let Some(entity_id) = lookup.get(&key) {
                links.push(ResolvedLink {
                    path: doc.path.clone(),
                    entity_id: *entity_id,
                    original_text: link.target.clone(),
                    origin: link.origin.clone(),
                    line: link.line,
                });
            }
        }
    }

    conflicts.sort();
    conflicts.dedup();
    Resolution {
        entities,
        links,
        conflicts,
    }
}

fn conflict(
    entity: String,
    field: ConflictField,
    mut claims: Vec<ConflictClaim>,
) -> ResolutionConflict {
    claims.sort();
    claims.dedup();
    ResolutionConflict {
        entity,
        field,
        claims,
    }
}

/// Returns the agreed comparison key per entity; disagreements become conflicts.
fn settle(
    claims: &Claims,
    field: ConflictField,
    conflicts: &mut Vec<ResolutionConflict>,
) -> BTreeSet<LinkKey> {
    let mut agreed = BTreeSet::new();
    for (entity, entries) in claims {
        let distinct: BTreeSet<&String> = entries.iter().map(|(_, _, compare)| compare).collect();
        if distinct.len() == 1 {
            agreed.insert(entity.clone());
        } else {
            let claims = entries
                .iter()
                .map(|(path, value, _)| ConflictClaim {
                    path: path.clone(),
                    value: value.clone(),
                })
                .collect();
            conflicts.push(conflict(entity.to_string(), field, claims));
        }
    }
    agreed
}

/// The value text of an agreed claim; the smallest by (path, value) for stability.
fn claim_text(claims: &Claims, key: &LinkKey) -> String {
    claims[key]
        .iter()
        .map(|(path, value, _)| (path, value))
        .min()
        .map(|(_, value)| value.clone())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(target: &str) -> ExtractedLink {
        ExtractedLink {
            target: target.into(),
            origin: LinkOrigin::Body,
            line: Some(1),
        }
    }

    fn doc(path: &str, links: &[&str], corrections: Vec<EntityCorrection>) -> DocumentInput {
        DocumentInput {
            path: path.into(),
            links: links.iter().map(|l| link(l)).collect(),
            corrections,
        }
    }

    fn correction(name: &str) -> EntityCorrection {
        EntityCorrection {
            name: name.into(),
            ..EntityCorrection::default()
        }
    }

    #[test]
    fn same_canonical_key_is_one_entity_and_first_display_wins() {
        let resolution = resolve(&[
            doc("b.md", &["elena  rostova"], vec![]),
            doc("a.md", &["Elena Rostova", "Harbor"], vec![]),
        ]);
        assert_eq!(resolution.entities.len(), 2);
        let elena = &resolution.entities[0];
        assert_eq!(elena.display_name, "Elena Rostova");
        assert_eq!(elena.kind, EntityKind::Unknown);
        assert_eq!(elena.kind_source, Source::Discovered);
        assert_eq!(resolution.links.len(), 3);
        assert_eq!(resolution.links[0].path, "a.md");
    }

    #[test]
    fn no_fuzzy_merging() {
        let resolution = resolve(&[doc("a.md", &["Elena", "Elena Rostova"], vec![])]);
        assert_eq!(resolution.entities.len(), 2);
    }

    #[test]
    fn corrections_override_discovery_globally() {
        let fix = EntityCorrection {
            kind: Some(EntityKind::Person),
            display_name: Some("Elena R.".into()),
            aliases: vec!["Elena".into()],
            ..correction("Elena Rostova")
        };
        let resolution = resolve(&[
            doc("ch.md", &["Elena", "ELENA ROSTOVA"], vec![]),
            doc("sheet.md", &[], vec![fix]),
        ]);
        assert!(resolution.conflicts.is_empty());
        assert_eq!(resolution.entities.len(), 1);
        let entity = &resolution.entities[0];
        assert_eq!(entity.kind, EntityKind::Person);
        assert_eq!(entity.kind_source, Source::Correction);
        assert_eq!(entity.display_name, "Elena R.");
        assert_eq!(entity.aliases[0].key.as_str(), "elena");
        assert!(resolution.links.iter().all(|l| l.entity_id == entity.id));
    }

    #[test]
    fn canonical_rename_keeps_old_name_as_alias() {
        let fix = EntityCorrection {
            canonical_name: Some("Elena Vance".into()),
            ..correction("Elena Rostova")
        };
        let resolution = resolve(&[doc("a.md", &["Elena Rostova"], vec![fix])]);
        let entity = &resolution.entities[0];
        assert_eq!(entity.canonical_name.as_str(), "elena vance");
        assert_eq!(entity.display_name, "Elena Vance");
        assert_eq!(entity.aliases[0].key.as_str(), "elena rostova");
        assert_eq!(resolution.links[0].entity_id, entity.id);
    }

    #[test]
    fn conflicting_corrections_are_reported_and_not_applied() {
        let person = EntityCorrection {
            kind: Some(EntityKind::Person),
            ..correction("Vance")
        };
        let place = EntityCorrection {
            kind: Some(EntityKind::Place),
            display_name: Some("Captain Vance".into()),
            ..correction("vance")
        };
        let other = EntityCorrection {
            kind: Some(EntityKind::Place),
            ..correction("Harbor")
        };
        let forward = [
            doc("b.md", &["Vance"], vec![place]),
            doc("a.md", &[], vec![person, other]),
        ];
        let reversed = [forward[1].clone(), forward[0].clone()];
        let resolution = resolve(&forward);
        assert_eq!(resolution, resolve(&reversed));

        assert_eq!(resolution.conflicts.len(), 1);
        let conflict = &resolution.conflicts[0];
        assert_eq!(conflict.entity, "vance");
        assert_eq!(conflict.field, ConflictField::Kind);
        let paths: Vec<_> = conflict.claims.iter().map(|c| c.path.as_str()).collect();
        assert_eq!(paths, ["a.md", "b.md"]);

        let vance = &resolution.entities[1];
        assert_eq!(vance.kind, EntityKind::Unknown);
        assert_eq!(vance.display_name, "Captain Vance");
        assert_eq!(resolution.entities[0].kind, EntityKind::Place);
    }

    #[test]
    fn agreeing_corrections_are_not_conflicts() {
        let fix = EntityCorrection {
            kind: Some(EntityKind::Person),
            ..correction("Vance")
        };
        let resolution = resolve(&[
            doc("a.md", &[], vec![fix.clone()]),
            doc("b.md", &[], vec![fix]),
        ]);
        assert!(resolution.conflicts.is_empty());
        assert_eq!(resolution.entities[0].kind, EntityKind::Person);
    }

    #[test]
    fn alias_claimed_by_two_entities_conflicts() {
        let claim = |name: &str| EntityCorrection {
            aliases: vec!["Captain".into()],
            ..correction(name)
        };
        let resolution = resolve(&[doc(
            "a.md",
            &["Captain"],
            vec![claim("Vance"), claim("Rostova")],
        )]);
        assert_eq!(resolution.conflicts.len(), 1);
        assert_eq!(resolution.conflicts[0].field, ConflictField::Alias);
        // No winner is picked: "Captain" stays its own discovered entity.
        assert_eq!(resolution.entities.len(), 3);
    }

    #[test]
    fn rename_colliding_with_existing_entity_is_rejected() {
        let fix = EntityCorrection {
            canonical_name: Some("Rostova".into()),
            ..correction("Elena")
        };
        let resolution = resolve(&[doc("a.md", &["Rostova"], vec![fix])]);
        assert_eq!(resolution.conflicts[0].field, ConflictField::CanonicalName);
        assert_eq!(resolution.entities.len(), 2);
    }
}
