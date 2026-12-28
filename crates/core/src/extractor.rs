//! Entity mention extraction from plain prose.
//!
//! The deterministic extractor in this module uses known entity names and
//! aliases, then flags capitalized multiword phrases as unknown candidates. It
//! does not load a statistical model or access the network.

use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

use unicode_normalization::char::canonical_combining_class;

use crate::{
    entity::{Entity, EntityKind},
    error::Result,
    normalize::normalize_link,
};

/// One entity mention found in a prose string.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntitySpan {
    /// The mention exactly as it appears in the input.
    pub text: String,
    /// The known entity kind, or [`EntityKind::Unknown`] for a heuristic candidate.
    pub entity_type: EntityKind,
    /// UTF-8 byte offset of the first mention byte in the input.
    pub byte_start: usize,
    /// Exclusive UTF-8 byte offset after the last mention byte in the input.
    pub byte_end: usize,
    /// Model confidence when the selected backend supplies one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence: Option<f32>,
}

/// Extracts entity mentions from prose using a caller-provided entity catalog.
pub trait EntityExtractor {
    /// Extracts mentions from `text`, using `entities` as the known-name
    /// dictionary. Returned offsets are UTF-8 byte offsets into `text`.
    fn extract(&self, text: &str, entities: &[Entity]) -> Result<Vec<EntitySpan>>;

    /// Analyze only the supplied paragraphs, preserving order and local byte ranges.
    /// Empty paragraphs retain their slot without invoking the model.
    fn extract_paragraphs(
        &self,
        paragraphs: &[&str],
        entities: &[Entity],
    ) -> Result<Vec<Vec<EntitySpan>>> {
        paragraphs
            .iter()
            .map(|text| {
                if text.trim().is_empty() {
                    Ok(Vec::new())
                } else {
                    self.extract(text, entities)
                }
            })
            .collect()
    }
}

/// A deterministic, dependency-free fallback extractor.
///
/// It matches canonical names, display names, and aliases case-insensitively.
/// It also reports consecutive capitalized words as unknown candidates. The
/// heuristic is intentionally simple and may report false positives.
#[derive(Debug, Default, Clone, Copy)]
pub struct DictionaryExtractor;

impl EntityExtractor for DictionaryExtractor {
    fn extract(&self, text: &str, entities: &[Entity]) -> Result<Vec<EntitySpan>> {
        Ok(dictionary_spans(text, &entity_patterns(entities)))
    }

    fn extract_paragraphs(
        &self,
        paragraphs: &[&str],
        entities: &[Entity],
    ) -> Result<Vec<Vec<EntitySpan>>> {
        let patterns = entity_patterns(entities);
        Ok(paragraphs
            .iter()
            .map(|text| dictionary_spans(text, &patterns))
            .collect())
    }
}

fn dictionary_spans(
    text: &str,
    patterns: &BTreeMap<Vec<String>, BTreeSet<EntityKind>>,
) -> Vec<EntitySpan> {
    let words = words(text);
    let known = match_known(&words, patterns, text);
    let candidates = capitalized_candidates(&words, text, &known);
    let mut spans = known;
    spans.extend(candidates);
    spans.sort_by_key(|hit| hit.byte_start);
    spans
}

#[derive(Debug)]
struct Word<'a> {
    text: &'a str,
    normalized: String,
    start: usize,
    end: usize,
}

fn words(text: &str) -> Vec<Word<'_>> {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let mut result = Vec::new();
    let mut cursor = 0;
    while cursor < chars.len() {
        if !is_word_char(chars[cursor].1) {
            cursor += 1;
            continue;
        }

        let start_index = cursor;
        cursor += 1;
        while cursor < chars.len() {
            if is_word_char(chars[cursor].1) {
                cursor += 1;
                continue;
            }
            if is_internal_joiner(chars[cursor].1)
                && cursor + 1 < chars.len()
                && is_word_char(chars[cursor + 1].1)
            {
                cursor += 1;
                continue;
            }
            break;
        }

        let start = chars[start_index].0;
        let end = if cursor < chars.len() {
            chars[cursor].0
        } else {
            text.len()
        };
        let word = &text[start..end];
        result.push(Word {
            text: word,
            normalized: normalize_link(word).to_string(),
            start,
            end,
        });
    }
    result
}

fn is_word_char(ch: char) -> bool {
    ch.is_alphanumeric() || canonical_combining_class(ch) != 0
}

fn is_internal_joiner(ch: char) -> bool {
    matches!(ch, '-' | '\u{2010}' | '\u{2011}' | '\'' | '\u{2019}')
}

// Compile once per chapter and avoid speculative candidates for saved appearances.
pub(crate) fn known_mentions(entities: &[Entity]) -> impl Fn(&str) -> Vec<EntitySpan> {
    // Item appearances require an explicit wikilink.
    let patterns = entity_patterns(
        entities
            .iter()
            .filter(|entity| entity.kind != EntityKind::Object),
    );
    move |text| match_known(&words(text), &patterns, text)
}

fn entity_patterns<'a>(
    entities: impl IntoIterator<Item = &'a Entity>,
) -> BTreeMap<Vec<String>, BTreeSet<EntityKind>> {
    let mut patterns = BTreeMap::new();
    for entity in entities {
        let names = std::iter::once(entity.canonical_name.as_str())
            .chain(std::iter::once(entity.display_name.as_str()))
            .chain(entity.aliases.iter().map(|alias| alias.display.as_str()));
        for name in names {
            let pattern: Vec<String> = words(name)
                .into_iter()
                .map(|word| word.normalized)
                .collect();
            if !pattern.is_empty() {
                patterns
                    .entry(pattern)
                    .or_insert_with(BTreeSet::new)
                    .insert(entity.kind);
            }
        }
    }
    patterns
}

fn match_known(
    words: &[Word<'_>],
    patterns: &BTreeMap<Vec<String>, BTreeSet<EntityKind>>,
    text: &str,
) -> Vec<EntitySpan> {
    let mut spans = Vec::new();
    let mut index = 0;
    while index < words.len() {
        let best = patterns
            .iter()
            .filter(|(pattern, _)| !pattern.is_empty() && pattern.len() <= words.len() - index)
            .filter(|(pattern, _)| {
                pattern
                    .iter()
                    .enumerate()
                    .all(|(offset, key)| words[index + offset].normalized == *key)
            })
            .max_by(|(left, _), (right, _)| left.len().cmp(&right.len()));

        let Some((pattern, kinds)) = best else {
            index += 1;
            continue;
        };
        let end_index = index + pattern.len() - 1;
        // A name claimed by multiple kinds is ambiguous; do not assign it a
        // misleading kind or allow a shorter overlapping name to win.
        if kinds.len() == 1 {
            if let Some(&entity_type) = kinds.iter().next() {
                spans.push(make_span(
                    text,
                    words[index].start,
                    words[end_index].end,
                    entity_type,
                ));
            }
        }
        index = end_index + 1;
    }
    spans
}

fn capitalized_candidates(words: &[Word<'_>], text: &str, known: &[EntitySpan]) -> Vec<EntitySpan> {
    let mut spans = Vec::new();
    let mut index = 0;
    while index < words.len() {
        if !is_capitalized(words[index].text) {
            index += 1;
            continue;
        }

        let start_index = index;
        let mut end_index = index;
        let mut capitalized_count = 1;
        while end_index + 1 < words.len() {
            let next = end_index + 1;
            if only_whitespace(&text[words[end_index].end..words[next].start])
                && is_capitalized(words[next].text)
            {
                end_index = next;
                capitalized_count += 1;
                continue;
            }
            if is_name_connector(words[next].normalized.as_str())
                && next + 1 < words.len()
                && only_whitespace(&text[words[end_index].end..words[next].start])
                && only_whitespace(&text[words[next].end..words[next + 1].start])
                && is_capitalized(words[next + 1].text)
            {
                end_index = next + 1;
                capitalized_count += 1;
                continue;
            }
            break;
        }

        let start = words[start_index].start;
        let end = words[end_index].end;
        if capitalized_count >= 2
            && !known
                .iter()
                .any(|span| ranges_overlap(start, end, span.byte_start, span.byte_end))
        {
            spans.push(make_span(text, start, end, EntityKind::Unknown));
        }
        index = end_index + 1;
    }
    spans
}

fn is_capitalized(word: &str) -> bool {
    word.chars()
        .find(|ch| ch.is_alphabetic())
        .is_some_and(char::is_uppercase)
}

fn is_name_connector(word: &str) -> bool {
    matches!(
        word,
        "and"
            | "at"
            | "de"
            | "del"
            | "den"
            | "der"
            | "di"
            | "du"
            | "la"
            | "le"
            | "of"
            | "the"
            | "van"
            | "von"
    )
}

fn only_whitespace(text: &str) -> bool {
    text.chars().all(char::is_whitespace)
}

fn ranges_overlap(
    left_start: usize,
    left_end: usize,
    right_start: usize,
    right_end: usize,
) -> bool {
    left_start < right_end && right_start < left_end
}

fn make_span(text: &str, start: usize, end: usize, entity_type: EntityKind) -> EntitySpan {
    EntitySpan {
        text: text[start..end].to_owned(),
        entity_type,
        byte_start: start,
        byte_end: end,
        confidence: None,
    }
}

#[cfg(test)]
mod tests {
    use super::{DictionaryExtractor, EntityExtractor, EntitySpan};
    use crate::{
        entity::{Alias, Entity, EntityKind, Source},
        normalize::normalize_link,
    };

    fn person() -> Entity {
        Entity {
            id: 1,
            canonical_name: normalize_link("Mara Venn"),
            display_name: "Mara Venn".into(),
            kind: EntityKind::Person,
            kind_source: Source::Correction,
            aliases: vec![Alias {
                key: normalize_link("Mara"),
                display: "Mara".into(),
            }],
        }
    }

    fn span(text: &str, kind: EntityKind, source: &str, start: usize) -> EntitySpan {
        EntitySpan {
            text: text.into(),
            entity_type: kind,
            byte_start: start,
            byte_end: start + source.len(),
            confidence: None,
        }
    }

    #[test]
    fn matches_canonical_names_and_aliases_case_insensitively() {
        let text = "MARA VENN met Mara at the station.";
        let found = DictionaryExtractor
            .extract(text, &[person()])
            .expect("extract mentions");

        assert_eq!(
            found,
            [
                span("MARA VENN", EntityKind::Person, "MARA VENN", 0),
                span("Mara", EntityKind::Person, "Mara", 14),
            ]
        );
    }

    #[test]
    fn discovers_capitalized_phrases_as_unknown_and_does_not_duplicate_known_names() {
        let text = "Mara Venn arrived at Northglass Lighthouse near the Gull and Lantern.";
        let found = DictionaryExtractor
            .extract(text, &[person()])
            .expect("extract mentions");

        assert_eq!(
            found,
            [
                span("Mara Venn", EntityKind::Person, "Mara Venn", 0),
                span(
                    "Northglass Lighthouse",
                    EntityKind::Unknown,
                    "Northglass Lighthouse",
                    21
                ),
                span(
                    "Gull and Lantern",
                    EntityKind::Unknown,
                    "Gull and Lantern",
                    52
                ),
            ]
        );
    }

    #[test]
    fn byte_offsets_slice_unicode_mentions_exactly() {
        let text = "— Élodie Venn reached Montréal City.";
        let found = DictionaryExtractor
            .extract(text, &[])
            .expect("extract mentions");

        assert_eq!(found.len(), 2);
        for mention in &found {
            assert_eq!(&text[mention.byte_start..mention.byte_end], mention.text);
            assert_eq!(mention.entity_type, EntityKind::Unknown);
        }
        assert_eq!(found[0].text, "Élodie Venn");
        assert_eq!(found[1].text, "Montréal City");
    }

    #[test]
    fn avoids_matching_a_name_inside_a_larger_word() {
        let text = "Marauders met Mara.";
        let found = DictionaryExtractor
            .extract(text, &[person()])
            .expect("extract mentions");

        assert_eq!(found.len(), 1);
        assert_eq!(found[0].text, "Mara");
        assert_eq!(found[0].byte_start, 14);
    }

    #[test]
    fn empty_input_returns_no_mentions() {
        let found = DictionaryExtractor
            .extract(" \n\t", &[person()])
            .expect("extract mentions");
        assert!(found.is_empty());
    }
}
