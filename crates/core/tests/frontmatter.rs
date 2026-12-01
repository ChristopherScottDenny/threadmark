#![allow(missing_docs)]

use threadmark_core::error::ThreadmarkError;
use threadmark_core::parser::{
    parse_chapter_frontmatter, parse_entity_frontmatter, ChapterFrontmatter, EntityFrontmatter,
    EntityType,
};

#[test]
fn parses_documented_chapter() {
    let markdown = concat!(
        "---\ntitle: The Arrival\npov: \"[[Elena Rostova]]\"\n",
        "location: \"[[Blackwood Harbor]]\"\ncharacters:\n  - \"[[Elena Rostova]]\"\n",
        "places:\n  - \"[[Blackwood Harbor]]\"\ntags:\n  - act-1\n",
        "summary: Elena arrives in Blackwood Harbor searching for Captain Vance.\n---\nBody"
    );
    assert_eq!(
        parse_chapter_frontmatter(markdown).unwrap(),
        Some(ChapterFrontmatter {
            title: Some("The Arrival".into()),
            pov: Some("[[Elena Rostova]]".into()),
            location: Some("[[Blackwood Harbor]]".into()),
            characters: Some(vec!["[[Elena Rostova]]".into()]),
            places: Some(vec!["[[Blackwood Harbor]]".into()]),
            tags: Some(vec!["act-1".into()]),
            summary: Some("Elena arrives in Blackwood Harbor searching for Captain Vance.".into()),
        })
    );
}

#[test]
fn parses_documented_entity_and_all_types() {
    let markdown = concat!(
        "---\ntype: character\naliases:\n  - Elena\n  - Rostova\n",
        "first_appearance: \"[[01-the-arrival]]\"\ntags:\n  - protagonist\n---\nBody"
    );
    assert_eq!(
        parse_entity_frontmatter(markdown).unwrap(),
        Some(EntityFrontmatter {
            entity_type: Some(EntityType::Character),
            aliases: Some(vec!["Elena".into(), "Rostova".into()]),
            first_appearance: Some("[[01-the-arrival]]".into()),
            tags: Some(vec!["protagonist".into()]),
        })
    );
    for (name, expected) in [
        ("character", EntityType::Character),
        ("place", EntityType::Place),
        ("faction", EntityType::Faction),
        ("item", EntityType::Item),
    ] {
        let markdown = format!("---\r\ntype: {name}\r\n...\r\n");
        assert_eq!(
            parse_entity_frontmatter(&markdown)
                .unwrap()
                .unwrap()
                .entity_type,
            Some(expected)
        );
    }
}

#[test]
fn handles_absent_optional_fields_and_frontmatter() {
    assert_eq!(parse_chapter_frontmatter("Body").unwrap(), None);
    assert_eq!(parse_entity_frontmatter("--- trailing\n").unwrap(), None);
    assert_eq!(
        parse_chapter_frontmatter("---\n---").unwrap(),
        Some(ChapterFrontmatter::default())
    );
    assert_eq!(
        parse_entity_frontmatter("---\ntype: place\naliases: []\nother: value\n...\n").unwrap(),
        Some(EntityFrontmatter {
            entity_type: Some(EntityType::Place),
            aliases: Some(vec![]),
            ..EntityFrontmatter::default()
        })
    );
    assert_eq!(
        parse_chapter_frontmatter("---\ntitle: null\ntags: null\n---").unwrap(),
        Some(ChapterFrontmatter::default())
    );
}

#[test]
fn rejects_malformed_and_invalid_frontmatter() {
    for markdown in [
        "---",
        "---\ntitle: missing close",
        "---\ntitle: [unterminated\n---",
        "---\n- a\n---",
        "---\nscalar\n---",
        "---\ntitle: one\n--- # second document\ntitle: two\n---",
        "---\ntitle: one\ntitle: two\n---",
    ] {
        assert!(
            matches!(
                parse_chapter_frontmatter(markdown),
                Err(ThreadmarkError::Parse(_))
            ),
            "{markdown:?}"
        );
        assert!(
            matches!(
                parse_entity_frontmatter(markdown),
                Err(ThreadmarkError::Parse(_))
            ),
            "{markdown:?}"
        );
    }
    for markdown in [
        "---\ntitle: 42\n---",
        "---\npov: [one]\n---",
        "---\ncharacters: Elena\n---",
        "---\nplaces: [ok, 42]\n---",
        "---\ntags: {key: value}\n---",
        "---\nsummary: true\n---",
        "---\ntitle: !!int invalid\n---",
    ] {
        assert!(
            matches!(
                parse_chapter_frontmatter(markdown),
                Err(ThreadmarkError::Parse(_))
            ),
            "{markdown:?}"
        );
    }
    for markdown in [
        "---\ntype: person\n---",
        "---\ntype: [place]\n---",
        "---\naliases: Elena\n---",
        "---\nfirst_appearance: 1\n---",
        "---\ntags: [ok, false]\n---",
    ] {
        assert!(
            matches!(
                parse_entity_frontmatter(markdown),
                Err(ThreadmarkError::Parse(_))
            ),
            "{markdown:?}"
        );
    }
}
