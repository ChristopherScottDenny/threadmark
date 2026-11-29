#![allow(missing_docs)]

use threadmark_core::error::ThreadmarkError;
use threadmark_core::parser::count_words;

#[test]
fn counts_unicode_alphanumeric_sequences_separated_by_punctuation() {
    let cases = [
        ("", 0),
        ("!?—…", 0),
        ("l’amour can't state-of-the-art 42.5", 10),
        ("東京42 café naïve Δ9", 4),
        ("e\u{301}clair", 2),
    ];

    for (markdown, expected) in cases {
        assert_eq!(count_words(markdown).unwrap(), expected, "{markdown:?}");
    }
}

#[test]
fn counts_link_labels_but_not_destinations_or_titles() {
    let cases = [
        (
            r#"Read [the story](https://example.com/hidden-words "Secret title") now."#,
            4,
        ),
        (
            "[first][ref] [second][ref]\n\n[ref]: https://example.com/hidden \"Secret title\"",
            2,
        ),
        ("pre[fix](https://example.com/hidden)suffix", 1),
    ];

    for (markdown, expected) in cases {
        assert_eq!(count_words(markdown).unwrap(), expected, "{markdown:?}");
    }
}

#[test]
fn preserves_inline_adjacency_and_counts_images_and_code() {
    let cases = [
        ("inter**nation**al un*break*able", 2),
        ("pre`code`post", 1),
        ("![silver moon](image.png \"Hidden title\") `code text`", 4),
        ("one\n\n```\ntwo three\n```\n\nfour", 4),
    ];

    for (markdown, expected) in cases {
        assert_eq!(count_words(markdown).unwrap(), expected, "{markdown:?}");
    }
}

#[test]
fn whitespace_and_markdown_block_boundaries_separate_words() {
    let cases = [
        ("one\ntwo  \nthree", 3),
        ("# one\n\nTwo\n\n- three\n- four", 4),
        ("one\n\n> two\n\nthree", 3),
        ("one\t\u{2003}two", 2),
    ];

    for (markdown, expected) in cases {
        assert_eq!(count_words(markdown).unwrap(), expected, "{markdown:?}");
    }
}

#[test]
fn excludes_valid_mapping_frontmatter_with_both_delimiters_and_line_endings() {
    let cases = [
        "---\ntitle: Hidden words\ntags:\n  - secret\n---\nVisible body",
        "---\ntitle: Hidden words\n...\nVisible body",
        "---\r\ntitle: Hidden words\r\n---\r\nVisible body",
        "---\r\ntitle: Hidden words\r\n...\r\nVisible body",
    ];

    for markdown in cases {
        assert_eq!(count_words(markdown).unwrap(), 2, "{markdown:?}");
    }
    assert_eq!(count_words("---\ntitle: Hidden\n---").unwrap(), 0);
}

#[test]
fn ordinary_markdown_without_an_exact_initial_delimiter_is_not_frontmatter() {
    let cases = [
        ("# A chapter\n\nWords in the body.", 6),
        ("\n---\ntitle: visible\n---\nBody", 3),
        ("--- trailing\ntitle: visible\n---\nBody", 4),
    ];

    for (markdown, expected) in cases {
        assert_eq!(count_words(markdown).unwrap(), expected, "{markdown:?}");
    }
}

#[test]
fn rejects_malformed_unterminated_or_non_mapping_frontmatter() {
    let cases = [
        "---\ntitle: [unterminated\n---\nBody",
        "---\n- a\n- sequence\n---\nBody",
        "---\na scalar\n---\nBody",
        "---\ntitle: hidden\n--- # another document\n- item\n---\nBody",
        "---\ntitle: hidden\n--- # another document\ntitle: another document\n---\nBody",
        "---\ntitle: Missing close\nBody",
        "---\ntitle: Not an exact close\n--- \nBody",
        "---\r\ntitle: Missing close\r\nBody",
        "---",
    ];

    for markdown in cases {
        assert!(
            matches!(count_words(markdown), Err(ThreadmarkError::Parse(_))),
            "expected parse error for {markdown:?}"
        );
    }
}
