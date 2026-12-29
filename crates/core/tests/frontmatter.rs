#![allow(missing_docs)]

use serde_json::{json, Value};
use threadmark_core::entity::EntityKind as EntityType;
use threadmark_core::error::ThreadmarkError;
use threadmark_core::parser::{
    count_words, parse_chapter_frontmatter, parse_entity_frontmatter, ChapterFrontmatter,
    EntityFrontmatter,
};

#[test]
fn parses_documented_chapter() {
    let markdown = concat!(
        "---\ntitle: The Arrival\nstatus: fact-checking\npov: \"[[Elena Rostova]]\"\n",
        "location: \"[[Blackwood Harbor]]\"\ncharacters:\n  - \"[[Elena Rostova]]\"\n",
        "places:\n  - \"[[Blackwood Harbor]]\"\ntags:\n  - act-1\n",
        "summary: Elena arrives in Blackwood Harbor searching for Captain Vance.\n---\nBody"
    );
    assert_eq!(
        parse_chapter_frontmatter(markdown).unwrap(),
        Some(ChapterFrontmatter {
            title: Some("The Arrival".into()),
            status: Some("fact-checking".into()),
            pov: Some("[[Elena Rostova]]".into()),
            location: Some("[[Blackwood Harbor]]".into()),
            characters: Some(vec!["[[Elena Rostova]]".into()]),
            places: Some(vec!["[[Blackwood Harbor]]".into()]),
            tags: Some(vec!["act-1".into()]),
            beats: None,
            writing_goals: None,
            summary: Some("Elena arrives in Blackwood Harbor searching for Captain Vance.".into()),
        })
    );
}

#[test]
fn parses_documented_entity_and_all_types() {
    let markdown = concat!(
        "---\ntype: person\nsummary: A sailor\naliases:\n  - Elena\n  - Rostova\n",
        "first_appearance: \"[[01-the-arrival]]\"\ntags:\n  - protagonist\n---\nBody"
    );
    assert_eq!(
        parse_entity_frontmatter(markdown).unwrap(),
        Some(EntityFrontmatter {
            entity_type: Some(EntityType::Person),
            summary: Some("A sailor".into()),
            aliases: Some(vec!["Elena".into(), "Rostova".into()]),
            first_appearance: Some("[[01-the-arrival]]".into()),
            tags: Some(vec!["protagonist".into()]),
        })
    );
    for (name, expected) in [
        ("person", EntityType::Person),
        ("place", EntityType::Place),
        ("organization", EntityType::Organization),
        ("event", EntityType::Event),
        ("object", EntityType::Object),
        ("concept", EntityType::Concept),
        ("unknown", EntityType::Unknown),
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
        "---\ntype: character\n---",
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

#[test]
fn rejects_invalid_explicit_tags_in_unknown_fields() {
    let markdown = "---\nextra: !!int invalid\n---\nBody";
    assert_eq!(
        (
            matches!(
                parse_chapter_frontmatter(markdown),
                Err(ThreadmarkError::Parse(_))
            ),
            matches!(
                parse_entity_frontmatter(markdown),
                Err(ThreadmarkError::Parse(_))
            ),
            matches!(count_words(markdown), Err(ThreadmarkError::Parse(_))),
        ),
        (true, true, true)
    );
}

#[test]
fn each_field_distinguishes_null_omitted_and_empty_lists() {
    let chapter_fields = [
        ("title", false),
        ("status", false),
        ("pov", false),
        ("location", false),
        ("characters", true),
        ("places", true),
        ("tags", true),
        ("summary", false),
    ];
    let entity_fields = [
        ("type", false),
        ("summary", false),
        ("aliases", true),
        ("first_appearance", false),
        ("tags", true),
    ];
    let chapter_empty = parse_chapter_frontmatter("---\n{}\n---").unwrap().unwrap();
    let entity_empty = parse_entity_frontmatter("---\n{}\n---").unwrap().unwrap();
    assert_eq!(chapter_empty, ChapterFrontmatter::default());
    assert_eq!(entity_empty, EntityFrontmatter::default());

    for (field, is_list) in chapter_fields {
        let null = format!("---\n{field}: null\n---");
        assert_eq!(
            parse_chapter_frontmatter(&null).unwrap(),
            Some(chapter_empty.clone()),
            "{field}"
        );
        if is_list {
            let empty = format!("---\n{field}: []\n---");
            let value =
                serde_json::to_value(parse_chapter_frontmatter(&empty).unwrap().unwrap()).unwrap();
            assert_eq!(value[field], json!([]), "{field}");
        }
    }
    for (field, is_list) in entity_fields {
        let null = format!("---\n{field}: null\n---");
        assert_eq!(
            parse_entity_frontmatter(&null).unwrap(),
            Some(entity_empty.clone()),
            "{field}"
        );
        if is_list {
            let empty = format!("---\n{field}: []\n---");
            let value =
                serde_json::to_value(parse_entity_frontmatter(&empty).unwrap().unwrap()).unwrap();
            assert_eq!(value[field], json!([]), "{field}");
        }
    }
}

#[test]
fn each_field_rejects_wrong_types_and_invalid_list_elements() {
    for field in ["title", "status", "pov", "location", "summary"] {
        for value in ["42", "true", "[text]", "{nested: text}"] {
            let markdown = format!("---\n{field}: {value}\n---");
            assert!(
                matches!(
                    parse_chapter_frontmatter(&markdown),
                    Err(ThreadmarkError::Parse(_))
                ),
                "{markdown}"
            );
        }
    }
    for field in ["characters", "places", "tags"] {
        for value in [
            "text",
            "{nested: text}",
            "[ok, null]",
            "[ok, {}]",
            "[ok, [nested]]",
            "[ok, 42]",
        ] {
            let markdown = format!("---\n{field}: {value}\n---");
            assert!(
                matches!(
                    parse_chapter_frontmatter(&markdown),
                    Err(ThreadmarkError::Parse(_))
                ),
                "{markdown}"
            );
        }
    }
    for field in ["type", "summary", "first_appearance"] {
        for value in ["42", "true", "[text]", "{nested: text}"] {
            let markdown = format!("---\n{field}: {value}\n---");
            assert!(
                matches!(
                    parse_entity_frontmatter(&markdown),
                    Err(ThreadmarkError::Parse(_))
                ),
                "{markdown}"
            );
        }
    }
    for field in ["aliases", "tags"] {
        for value in [
            "text",
            "{nested: text}",
            "[ok, null]",
            "[ok, {}]",
            "[ok, [nested]]",
            "[ok, 42]",
        ] {
            let markdown = format!("---\n{field}: {value}\n---");
            assert!(
                matches!(
                    parse_entity_frontmatter(&markdown),
                    Err(ThreadmarkError::Parse(_))
                ),
                "{markdown}"
            );
        }
    }
    for value in ["Person", "PLACE", "character", "\"\""] {
        let markdown = format!("---\ntype: {value}\n---");
        assert!(
            matches!(
                parse_entity_frontmatter(&markdown),
                Err(ThreadmarkError::Parse(_))
            ),
            "{markdown}"
        );
    }
}

#[test]
fn both_parsers_respect_frontmatter_boundaries() {
    for newline in ["\n", "\r\n"] {
        for close in ["---", "..."] {
            for ending in ["", newline] {
                let markdown = format!(
                    "---{newline}title: Arrival{newline}type: place{newline}{close}{ending}"
                );
                assert_eq!(
                    parse_chapter_frontmatter(&markdown)
                        .unwrap()
                        .unwrap()
                        .title
                        .as_deref(),
                    Some("Arrival")
                );
                assert_eq!(
                    parse_entity_frontmatter(&markdown)
                        .unwrap()
                        .unwrap()
                        .entity_type,
                    Some(EntityType::Place)
                );
            }
        }
        for mapping in ["", "  ", "{}"] {
            let markdown = format!("---{newline}{mapping}{newline}---");
            assert_eq!(
                parse_chapter_frontmatter(&markdown).unwrap(),
                Some(ChapterFrontmatter::default())
            );
            assert_eq!(
                parse_entity_frontmatter(&markdown).unwrap(),
                Some(EntityFrontmatter::default())
            );
        }
    }
    for markdown in [
        " ---\ntitle: Name\n---",
        "--- trailing\ntitle: Name\n---",
        "\n---\ntitle: Name\n---",
    ] {
        assert_eq!(
            parse_chapter_frontmatter(markdown).unwrap(),
            None,
            "{markdown:?}"
        );
        assert_eq!(
            parse_entity_frontmatter(markdown).unwrap(),
            None,
            "{markdown:?}"
        );
    }
    for markdown in ["---\ntitle: Name\n--- ", "---\ntype: place\n... # comment"] {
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
}

#[test]
fn body_does_not_affect_typed_metadata() {
    let frontmatter = "---\ntitle: Arrival\ntype: place\n---\n";
    let chapter = parse_chapter_frontmatter(frontmatter).unwrap();
    let entity = parse_entity_frontmatter(frontmatter).unwrap();
    for body in [
        "",
        "# Heading\n[[Elena]]",
        "---\ninvalid: [\n...\n[[Harbor]]",
        "type: [not yaml\n",
    ] {
        let markdown = format!("{frontmatter}{body}");
        assert_eq!(
            parse_chapter_frontmatter(&markdown).unwrap(),
            chapter,
            "{body:?}"
        );
        assert_eq!(
            parse_entity_frontmatter(&markdown).unwrap(),
            entity,
            "{body:?}"
        );
    }
}

#[test]
fn ignores_valid_unknown_fields_and_preserves_typed_values() {
    let markdown = concat!(
        "---\ntitle: \"42\"\npov: \"true\"\nlocation: \"[[港]]\"\n",
        "characters: [\"[[Élena]]\", \"[[Élena]]\", \"42\"]\n",
        "places: []\ntags: [\"true\", \"false\"]\n",
        "summary: |\n  First line\n  第二行\n",
        "type: person\naliases: [\"42\", \"42\", \"真\"]\n",
        "first_appearance: \"[[01]]\"\n",
        "extra: {nested: [1, true, {key: value}]}\n---\nBody"
    );
    let chapter = parse_chapter_frontmatter(markdown).unwrap().unwrap();
    let entity = parse_entity_frontmatter(markdown).unwrap().unwrap();
    assert_eq!(
        chapter,
        ChapterFrontmatter {
            title: Some("42".into()),
            status: None,
            pov: Some("true".into()),
            location: Some("[[港]]".into()),
            characters: Some(vec!["[[Élena]]".into(), "[[Élena]]".into(), "42".into()]),
            places: Some(vec![]),
            tags: Some(vec!["true".into(), "false".into()]),
            beats: None,
            writing_goals: None,
            summary: Some("First line\n第二行\n".into()),
        }
    );
    assert_eq!(
        entity,
        EntityFrontmatter {
            entity_type: Some(EntityType::Person),
            summary: Some("First line\n第二行\n".into()),
            aliases: Some(vec!["42".into(), "42".into(), "真".into()]),
            first_appearance: Some("[[01]]".into()),
            tags: Some(vec!["true".into(), "false".into()]),
        }
    );

    let chapter_json = serde_json::to_value(&chapter).unwrap();
    let entity_json = serde_json::to_value(&entity).unwrap();
    assert_eq!(entity_json["type"], "person");
    assert_eq!(entity_json.get("entity_type"), None);
    assert_eq!(
        serde_json::from_value::<ChapterFrontmatter>(chapter_json).unwrap(),
        chapter
    );
    assert_eq!(
        serde_json::from_value::<EntityFrontmatter>(entity_json).unwrap(),
        entity
    );
    for (entity_type, expected) in [
        (EntityType::Person, "person"),
        (EntityType::Place, "place"),
        (EntityType::Organization, "organization"),
        (EntityType::Event, "event"),
        (EntityType::Object, "object"),
        (EntityType::Concept, "concept"),
        (EntityType::Unknown, "unknown"),
    ] {
        let serialized = serde_json::to_value(entity_type).unwrap();
        assert_eq!(serialized, Value::String(expected.into()));
        assert_eq!(
            serde_json::from_value::<EntityType>(serialized).unwrap(),
            entity_type
        );
    }
}

#[test]
fn word_count_does_not_validate_typed_fields() {
    let markdown = "---\ntitle: 42\ntype: character\n---\nTwo words";
    assert_eq!(count_words(markdown).unwrap(), 2);
    assert!(matches!(
        parse_chapter_frontmatter(markdown),
        Err(ThreadmarkError::Parse(_))
    ));
    assert!(matches!(
        parse_entity_frontmatter(markdown),
        Err(ThreadmarkError::Parse(_))
    ));
}

#[test]
fn yaml_core_uppercase_null_is_absent_for_optional_fields() {
    let markdown = "---\ntitle: NULL\ntype: NULL\n---\nBody";
    assert_eq!(
        (
            matches!(
                parse_chapter_frontmatter(markdown),
                Ok(Some(ChapterFrontmatter { title: None, .. }))
            ),
            matches!(
                parse_entity_frontmatter(markdown),
                Ok(Some(EntityFrontmatter {
                    entity_type: None,
                    ..
                }))
            ),
        ),
        (true, true)
    );
}

#[test]
fn yaml_core_uppercase_boolean_is_not_a_string() {
    let markdown = "---\ntitle: TRUE\nfirst_appearance: TRUE\n---\nBody";
    assert_eq!(
        (
            matches!(
                parse_chapter_frontmatter(markdown),
                Err(ThreadmarkError::Parse(_))
            ),
            matches!(
                parse_entity_frontmatter(markdown),
                Err(ThreadmarkError::Parse(_))
            ),
            count_words(markdown).unwrap(),
        ),
        (true, true, 1)
    );
}

#[test]
fn explicit_tags_control_quoted_scalar_types() {
    let scalar = "---\ntitle: !!int \"42\"\nfirst_appearance: !!int \"42\"\n---\nBody";
    let list = "---\ntags: [!!bool \"false\"]\n---\nBody";
    assert_eq!(
        (
            matches!(
                parse_chapter_frontmatter(scalar),
                Err(ThreadmarkError::Parse(_))
            ),
            matches!(
                parse_entity_frontmatter(scalar),
                Err(ThreadmarkError::Parse(_))
            ),
            matches!(
                parse_chapter_frontmatter(list),
                Err(ThreadmarkError::Parse(_))
            ),
            matches!(
                parse_entity_frontmatter(list),
                Err(ThreadmarkError::Parse(_))
            ),
            count_words(scalar).unwrap(),
            count_words(list).unwrap(),
        ),
        (true, true, true, true, 1, 1)
    );
}

#[test]
fn ignores_valid_explicitly_tagged_unknown_fields() {
    let markdown = "---\nextra: {number: !!int \"42\", flag: !!bool \"false\"}\n---\nBody";
    assert_eq!(
        parse_chapter_frontmatter(markdown).unwrap(),
        Some(ChapterFrontmatter::default())
    );
    assert_eq!(
        parse_entity_frontmatter(markdown).unwrap(),
        Some(EntityFrontmatter::default())
    );
    assert_eq!(count_words(markdown).unwrap(), 1);
}

#[test]
fn accepts_yaml_core_explicit_scalars_in_unknown_fields() {
    let values = [
        "!!int 0x2a",
        "!!int 0o52",
        "!!int \"0x2a\"",
        "!!int \"0o52\"",
        "!!bool true",
        "!!bool TRUE",
        "!!bool \"False\"",
        "!!null null",
        "!!null NULL",
        "!!null \"Null\"",
        "!!str 42",
        "!!str 0x2a",
    ];
    let mut failures = Vec::new();
    for value in values {
        let markdown = format!("---\nextra: {{nested: [{value}]}}\n---\nBody");
        let chapter = matches!(parse_chapter_frontmatter(&markdown), Ok(Some(metadata)) if metadata == ChapterFrontmatter::default());
        let entity = matches!(parse_entity_frontmatter(&markdown), Ok(Some(metadata)) if metadata == EntityFrontmatter::default());
        let words = matches!(count_words(&markdown), Ok(1));
        if !(chapter && entity && words) {
            failures.push((value, chapter, entity, words));
        }
    }
    assert!(
        failures.is_empty(),
        "failed (value, chapter, entity, count): {failures:?}"
    );
}

#[test]
fn rejects_invalid_explicit_scalars_nested_in_unknown_fields() {
    let values = ["!!int invalid", "!!bool maybe", "!!null not-null"];
    let mut failures = Vec::new();
    for value in values {
        let markdown = format!("---\nextra:\n  nested:\n    - {{bad: {value}}}\n---\nBody");
        let chapter = matches!(
            parse_chapter_frontmatter(&markdown),
            Err(ThreadmarkError::Parse(_))
        );
        let entity = matches!(
            parse_entity_frontmatter(&markdown),
            Err(ThreadmarkError::Parse(_))
        );
        let words = matches!(count_words(&markdown), Err(ThreadmarkError::Parse(_)));
        if !(chapter && entity && words) {
            failures.push((value, chapter, entity, words));
        }
    }
    assert!(
        failures.is_empty(),
        "failed (value, chapter, entity, count): {failures:?}"
    );
}

#[test]
fn resolves_valid_aliases_for_typed_and_unknown_fields() {
    let markdown = concat!(
        "---\n",
        "extra: &extra {label: &label \"42\", labels: &labels [\"TRUE\", \"NULL\"]}\n",
        "other: *extra\n",
        "title: *label\n",
        "type: &kind place\n",
        "first_appearance: *label\n",
        "characters: *labels\n",
        "aliases: *labels\n",
        "---\nBody"
    );
    let chapter = parse_chapter_frontmatter(markdown).unwrap().unwrap();
    let entity = parse_entity_frontmatter(markdown).unwrap().unwrap();
    assert_eq!(chapter.title.as_deref(), Some("42"));
    assert_eq!(chapter.characters, Some(vec!["TRUE".into(), "NULL".into()]));
    assert_eq!(entity.entity_type, Some(EntityType::Place));
    assert_eq!(entity.first_appearance.as_deref(), Some("42"));
    assert_eq!(entity.aliases, Some(vec!["TRUE".into(), "NULL".into()]));
    assert_eq!(count_words(markdown).unwrap(), 1);
}

#[test]
fn quoted_and_explicit_string_scalars_remain_strings() {
    let markdown = concat!(
        "---\n",
        "title: \"NULL\"\npov: 'TRUE'\nlocation: !!str 0x2a\n",
        "summary: !!str 42\ncharacters: [\"0o52\", 'false', !!str NULL]\n",
        "type: !!str place\nfirst_appearance: \"42\"\n",
        "aliases: [\"NULL\", 'TRUE', !!str 0x2a]\n---\nBody"
    );
    let chapter = parse_chapter_frontmatter(markdown).unwrap().unwrap();
    let entity = parse_entity_frontmatter(markdown).unwrap().unwrap();
    assert_eq!(chapter.title.as_deref(), Some("NULL"));
    assert_eq!(chapter.pov.as_deref(), Some("TRUE"));
    assert_eq!(chapter.location.as_deref(), Some("0x2a"));
    assert_eq!(chapter.summary.as_deref(), Some("42"));
    assert_eq!(
        chapter.characters,
        Some(vec!["0o52".into(), "false".into(), "NULL".into()])
    );
    assert_eq!(entity.entity_type, Some(EntityType::Place));
    assert_eq!(entity.first_appearance.as_deref(), Some("42"));
    assert_eq!(
        entity.aliases,
        Some(vec!["NULL".into(), "TRUE".into(), "0x2a".into()])
    );
}

#[test]
fn accepts_recursive_aliases_in_unknown_metadata() {
    for metadata in [
        "extra: &self [*self]",
        "extra: &self {self: *self}",
        "extra: &first [ &second {parent: *first}, *second ]",
    ] {
        let markdown = format!("---\n{metadata}\n---\nBody");
        assert_eq!(
            parse_chapter_frontmatter(&markdown).unwrap(),
            Some(ChapterFrontmatter::default()),
            "{metadata}"
        );
        assert_eq!(
            parse_entity_frontmatter(&markdown).unwrap(),
            Some(EntityFrontmatter::default()),
            "{metadata}"
        );
        assert_eq!(count_words(&markdown).unwrap(), 1, "{metadata}");
    }
}

#[test]
fn rejects_recursive_aliases_in_typed_string_lists() {
    let markdown = "---\nextra: &self [*self]\ncharacters: *self\naliases: *self\n---\nBody";
    assert!(matches!(
        parse_chapter_frontmatter(markdown),
        Err(ThreadmarkError::Parse(_))
    ));
    assert!(matches!(
        parse_entity_frontmatter(markdown),
        Err(ThreadmarkError::Parse(_))
    ));
    assert_eq!(count_words(markdown).unwrap(), 1);
}

fn alias_expansion_fixture(prefix: &str, depth: usize) -> String {
    let mut markdown = format!("---\n{prefix}level0: &level0 [leaf]\n");
    for level in 1..=depth {
        let previous = level - 1;
        markdown.push_str(&format!(
            "level{level}: &level{level} [*level{previous}, *level{previous}]\n"
        ));
    }
    markdown.push_str("---\nBody");
    markdown
}

#[test]
fn accepts_modest_shared_alias_graph_in_unknown_metadata() {
    let markdown = alias_expansion_fixture("", 12);
    assert_eq!(
        parse_chapter_frontmatter(&markdown).unwrap(),
        Some(ChapterFrontmatter::default())
    );
    assert_eq!(
        parse_entity_frontmatter(&markdown).unwrap(),
        Some(EntityFrontmatter::default())
    );
    assert_eq!(count_words(&markdown).unwrap(), 1);
}

#[test]
fn rejects_alias_expansion_exceeding_resource_budget() {
    let markdown = alias_expansion_fixture("", 16);
    assert!(matches!(
        parse_chapter_frontmatter(&markdown),
        Err(ThreadmarkError::Parse(_))
    ));
    assert!(matches!(
        parse_entity_frontmatter(&markdown),
        Err(ThreadmarkError::Parse(_))
    ));
    assert!(matches!(
        count_words(&markdown),
        Err(ThreadmarkError::Parse(_))
    ));
}

#[test]
fn rejects_duplicate_keys_before_alias_expansion_fixture() {
    let markdown = alias_expansion_fixture("duplicate: first\nduplicate: second\n", 16);
    assert!(matches!(
        parse_chapter_frontmatter(&markdown),
        Err(ThreadmarkError::Parse(_))
    ));
    assert!(matches!(
        parse_entity_frontmatter(&markdown),
        Err(ThreadmarkError::Parse(_))
    ));
    assert!(matches!(
        count_words(&markdown),
        Err(ThreadmarkError::Parse(_))
    ));
}

#[test]
fn rejects_equal_numeric_mapping_keys_in_unknown_metadata() {
    let cases = ["1.0: a, 1.00: b", "1: a, 0x1: b"];
    let mut failures = Vec::new();
    for case in cases {
        let markdown = format!("---\nextra: {{{case}}}\n---\nBody");
        let chapter = matches!(
            parse_chapter_frontmatter(&markdown),
            Err(ThreadmarkError::Parse(_))
        );
        let entity = matches!(
            parse_entity_frontmatter(&markdown),
            Err(ThreadmarkError::Parse(_))
        );
        let words = matches!(count_words(&markdown), Err(ThreadmarkError::Parse(_)));
        if !(chapter && entity && words) {
            failures.push((case, chapter, entity, words));
        }
    }
    assert!(
        failures.is_empty(),
        "failed (keys, chapter, entity, count): {failures:?}"
    );
}

#[test]
fn rejects_duplicate_mapping_keys_regardless_of_entry_order() {
    for mapping in [
        "{? {a: 1, b: 2}: x, ? {b: 2, a: 1}: y}",
        "{? [&first {a: 1, b: 2}, *first]: x, ? [{b: 2, a: 1}, {b: 2, a: 1}]: y}",
        "{!foo bar: x, !foo bar: y}",
        "{? !foo {a: 1, b: 2}: x, ? !foo {b: 2, a: 1}: y}",
        "{? !foo [a, {x: 1}]: x, ? !foo [a, {x: 1}]: y}",
    ] {
        let markdown = format!("---\nextra: {mapping}\n---\nBody");
        assert_eq!(
            (
                matches!(
                    parse_chapter_frontmatter(&markdown),
                    Err(ThreadmarkError::Parse(_))
                ),
                matches!(
                    parse_entity_frontmatter(&markdown),
                    Err(ThreadmarkError::Parse(_))
                ),
                matches!(count_words(&markdown), Err(ThreadmarkError::Parse(_))),
            ),
            (true, true, true),
            "{mapping}"
        );
    }
}

#[test]
fn differently_tagged_scalar_keys_are_distinct() {
    let markdown =
        "---\ntitle: !foo bar\ntype: !foo place\nextra: {!foo bar: x, !other bar: y, bar: z}\n---\nBody";
    assert_eq!(
        parse_chapter_frontmatter(markdown)
            .unwrap()
            .unwrap()
            .title
            .as_deref(),
        Some("bar")
    );
    assert_eq!(
        parse_entity_frontmatter(markdown)
            .unwrap()
            .unwrap()
            .entity_type,
        Some(EntityType::Place)
    );
    assert_eq!(count_words(markdown).unwrap(), 1);
}

#[test]
fn differently_tagged_collection_keys_are_distinct() {
    let markdown = concat!(
        "---\nextra: {",
        "? !foo {a: 1}: x, ? !other {a: 1}: y, ? {a: 1}: z, ",
        "? !foo [a]: i, ? !other [a]: j, ? [a]: k}\n---\nBody"
    );
    assert_eq!(
        parse_chapter_frontmatter(markdown).unwrap(),
        Some(ChapterFrontmatter::default())
    );
    assert_eq!(
        parse_entity_frontmatter(markdown).unwrap(),
        Some(EntityFrontmatter::default())
    );
    assert_eq!(count_words(markdown).unwrap(), 1);
}

#[test]
fn chapter_beats_are_ordered_independently_of_prose() {
    let markdown = "---
beats:
  - {id: b, title: Leave, description: Close the door, position: 2, status: planned}
  - {id: a, title: Enter, description: Open the door, position: 1, status: revised}
---
One.

---

Two.";
    let beats = parse_chapter_frontmatter(markdown)
        .unwrap()
        .unwrap()
        .beats
        .unwrap();
    assert_eq!(beats[0].id, "a");
    assert_eq!(beats[0].status, "revised");
    assert_eq!(beats[1].description, "Close the door");
    assert_eq!(count_words(markdown).unwrap(), 2);
    for malformed in [
        markdown.replace("id: b", "id: a"),
        markdown.replace("position: 2", "position: two"),
        "---\nbeats: text\n---".into(),
    ] {
        assert!(parse_chapter_frontmatter(&malformed).is_err());
    }
}

#[test]
fn chapter_goals_share_cli_validation_and_exclude_metadata_from_counts() {
    let markdown = "---\nwriting_goals: {words: 1200}\n---\nFirst\n\n---\n\nSecond";
    let goals = parse_chapter_frontmatter(markdown)
        .unwrap()
        .unwrap()
        .writing_goals
        .unwrap();
    assert_eq!(goals.words, Some(1200));
    assert_eq!(goals.reading_time_seconds, None);
    assert_eq!(count_words(markdown).unwrap(), 2);
    for invalid in ["words: 0", "reading_time_seconds: -1", "wpm: 240"] {
        assert!(parse_chapter_frontmatter(&markdown.replace("words: 1200", invalid)).is_err());
    }
}
