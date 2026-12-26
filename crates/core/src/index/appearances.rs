//! Saved manuscript occurrences. Use the resolved catalog, never speculative model hits.
use crate::{
    entity::Entity,
    error::Result,
    extractor::{DictionaryExtractor, EntityExtractor},
    normalize::normalize_link,
    parser::split_frontmatter,
};
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::BTreeMap;

/// A navigable chapter occurrence in saved Markdown.
#[derive(Debug, Serialize)]
pub struct Appearance {
    /// Vault-relative chapter.
    pub path: String,
    /// One-based scene number.
    pub scene: i64,
    /// One-based source line, including YAML.
    pub line: i64,
    /// Matched source including brackets for explicit links.
    pub text: String,
    /// Whether the author linked this mention.
    pub linked: bool,
    /// Short context around the match.
    pub excerpt: String,
    /// Zero-based occurrence of this spelling within the scene.
    pub ordinal: i64,
}

pub(super) fn index_chapter(
    db: &Connection,
    id: i64,
    source: &str,
    entities: &[Entity],
) -> Result<()> {
    let source = source.trim_start_matches('\u{feff}');
    let (_, body) = split_frontmatter(source)?;
    let mut names = BTreeMap::new();
    for entity in entities {
        names.insert(entity.canonical_name.clone(), entity.id);
        for alias in &entity.aliases {
            names.insert(alias.key.clone(), entity.id);
        }
    }
    let mut insert = db.prepare("INSERT INTO appearances(document_id,entity_id,scene,line,text,linked,excerpt,ordinal) VALUES(?,?,?,?,?,?,?,?)")?;
    let mut scene = 1i64;
    let mut depth = 0;
    let mut blocked = 0;
    let mut ordinals = BTreeMap::new();
    let mut line = 1 + source[..source.len() - body.len()]
        .bytes()
        .filter(|&b| b == b'\n')
        .count();
    let mut cursor = 0;
    for (event, range) in Parser::new_ext(body, Options::ENABLE_WIKILINKS).into_offset_iter() {
        let mut record = |target: &str, start: usize, end: usize, linked: bool| -> Result<()> {
            let Some(entity) = names.get(&normalize_link(target)) else {
                return Ok(());
            };
            let text = &body[start..end];
            let ordinal = ordinals.entry((scene, text)).or_insert(0i64);
            line += body[cursor..start].bytes().filter(|&b| b == b'\n').count();
            cursor = start;
            let from = body[..start]
                .char_indices()
                .rev()
                .take_while(|(_, c)| *c != '\n')
                .take(36)
                .last()
                .map_or(start, |(i, _)| i);
            let excerpt: String = body[from..]
                .chars()
                .take_while(|c| *c != '\n')
                .take(110)
                .collect();
            insert.execute(params![
                id,
                entity,
                scene,
                line as i64,
                text,
                linked,
                excerpt,
                *ordinal
            ])?;
            *ordinal += 1;
            Ok(())
        };
        match event {
            Event::Rule if depth == 0 => scene += 1,
            Event::Start(tag) => {
                depth += 1;
                if let Tag::Link {
                    link_type: LinkType::WikiLink { .. },
                    dest_url,
                    ..
                } = &tag
                {
                    if blocked == 0 {
                        record(
                            dest_url.split('#').next().unwrap_or_default().trim(),
                            range.start,
                            range.end,
                            true,
                        )?;
                    }
                }
                if matches!(
                    tag,
                    Tag::Link { .. } | Tag::Image { .. } | Tag::CodeBlock(_)
                ) {
                    blocked += 1;
                }
            }
            Event::End(tag) => {
                depth -= 1;
                if matches!(tag, TagEnd::Link | TagEnd::Image | TagEnd::CodeBlock) {
                    blocked -= 1;
                }
            }
            Event::Text(_) if blocked == 0 => {
                for hit in DictionaryExtractor.extract(&body[range.clone()], entities)? {
                    record(
                        &hit.text,
                        range.start + hit.byte_start,
                        range.start + hit.byte_end,
                        false,
                    )?;
                }
            }
            _ => {}
        }
    }
    db.execute("UPDATE documents SET scanned=1 WHERE id=?", [id])?;
    Ok(())
}
