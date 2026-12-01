#![allow(missing_docs)]

use threadmark_core::error::ThreadmarkError;
use threadmark_core::parser::{count_words, document_stats, parse_markdown, DocumentStats};

#[test]
fn combines_existing_word_and_wikilink_rules() {
    let markdown = concat!(
        "---\ntitle: Hidden words\npov: \"[[Metadata]]\"\n---\n",
        "inter**nation**al [[Elena]] [[Harbor]] [[Elena|friend]] ",
        "[[Elena#chapter]] [[elena]] ![[Harbor#pier|view]] ",
        "`[[Code]]` \\[[Escaped]]\n\n```\n[[Fence]]\n```\n"
    );
    let stats = document_stats(markdown).expect("valid markdown");

    assert_eq!(stats.words, count_words(markdown).unwrap());
    assert_eq!(stats.wikilinks, parse_markdown(markdown).wikilinks.len());
    assert_eq!(stats.wikilinks, 6);
    assert_eq!(stats.unique_wikilinks, 3);
    assert!(stats.has_frontmatter);
}

#[test]
fn empty_and_frontmatter_only_documents() {
    for (markdown, has_frontmatter) in [
        ("", false),
        ("   \n", false),
        ("---\n---", true),
        ("---\ntitle: Hidden words\n...\n", true),
    ] {
        let stats = document_stats(markdown).expect("valid markdown");
        assert_eq!(stats.words, 0, "{markdown:?}");
        assert_eq!(stats.wikilinks, 0, "{markdown:?}");
        assert_eq!(stats.unique_wikilinks, 0, "{markdown:?}");
        assert_eq!(stats.has_frontmatter, has_frontmatter, "{markdown:?}");
    }

    let stats = document_stats("A body with [[Link]].").unwrap();
    assert_eq!(stats.words, count_words("A body with [[Link]].").unwrap());
    assert_eq!(stats.wikilinks, 1);
    assert_eq!(stats.unique_wikilinks, 1);
    assert!(!stats.has_frontmatter);
}

#[test]
fn frontmatter_recognition_and_errors_follow_word_counting() {
    for markdown in [
        "---\ntitle: [unterminated\n---\nBody",
        "---\n- a\n- sequence\n---\nBody",
        "---\na scalar\n---\nBody",
        "---\ntitle: one\n--- # second document\ntitle: two\n---\nBody",
        "---\ntitle: missing close\nBody",
        "---",
    ] {
        assert!(matches!(
            count_words(markdown),
            Err(ThreadmarkError::Parse(_))
        ));
        assert!(
            matches!(document_stats(markdown), Err(ThreadmarkError::Parse(_))),
            "{markdown:?}"
        );
    }

    for markdown in [
        "\n---\ntitle: visible\n---\nBody",
        "--- trailing\ntitle: visible\n---\nBody",
    ] {
        let stats = document_stats(markdown).expect("ordinary markdown");
        assert!(!stats.has_frontmatter, "{markdown:?}");
        assert_eq!(stats.words, count_words(markdown).unwrap());
    }
}

#[test]
fn line_endings_produce_identical_statistics() {
    for closing in ["---", "..."] {
        let lf = format!("---\ntitle: Hidden\n{closing}\n# Chapter\n[[Elena]] [[Elena|again]]\n");
        let crlf = lf.replace('\n', "\r\n");
        let a = document_stats(&lf).unwrap();
        let b = document_stats(&crlf).unwrap();
        assert_eq!(
            (a.words, a.wikilinks, a.unique_wikilinks, a.has_frontmatter),
            (b.words, b.wikilinks, b.unique_wikilinks, b.has_frontmatter)
        );
    }
}

#[test]
fn statistics_serialize_and_deserialize_with_stable_keys() {
    let stats = document_stats("[[Elena]] [[Harbor]] [[Elena]]").unwrap();
    let value = serde_json::to_value(&stats).expect("serialize stats");
    assert_eq!(
        value,
        serde_json::json!({
            "words": stats.words,
            "wikilinks": 3,
            "unique_wikilinks": 2,
            "has_frontmatter": false,
        })
    );
    let round_trip: DocumentStats = serde_json::from_value(value).expect("deserialize stats");
    assert_eq!(round_trip.words, stats.words);
    assert_eq!(round_trip.wikilinks, stats.wikilinks);
    assert_eq!(round_trip.unique_wikilinks, stats.unique_wikilinks);
    assert_eq!(round_trip.has_frontmatter, stats.has_frontmatter);
}
