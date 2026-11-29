use threadmark_core::{error::ThreadmarkError, parser::count_words};

#[test]
fn counts_unicode_alphanumeric_runs() {
    for (markdown, expected) in [
        ("", 0),
        ("!?—…", 0),
        ("l’amour can't state-of-the-art 42.5", 10),
        ("東京42 café naïve Δ9", 4),
        ("e\u{301}clair", 2),
    ] {
        assert_eq!(count_words(markdown).unwrap(), expected, "{markdown:?}");
    }
}

#[test]
fn counts_rendered_markdown_text_with_inline_adjacency() {
    for (markdown, expected) in [
        ("inter**nation**al un*break*able", 2),
        ("pre`code`post pre[fix](url \"hidden title\")suffix", 2),
        ("![silver moon](image.png \"Hidden title\") `code text`", 4),
        (
            "[first][ref] [second][ref]\n\n[ref]: https://example.com \"title\"",
            2,
        ),
        ("one\n\n```\ntwo three\n```\n\nfour", 4),
        ("one\ntwo  \nthree", 3),
        ("# one\n\nTwo\n\n- three\n- four", 4),
        ("pre<em>fix</em>", 1),
        ("before\n\n<div>hidden words</div>\n\nafter", 2),
    ] {
        assert_eq!(count_words(markdown).unwrap(), expected, "{markdown:?}");
    }
}

#[test]
fn excludes_valid_frontmatter() {
    for markdown in [
        "---\ntitle: Hidden words\ntags:\n  - secret\n---\nVisible body",
        "---\ntitle: Hidden words\n...\nVisible body",
        "---\r\ntitle: Hidden words\r\n---\r\nVisible body",
        "---\r\ntitle: Hidden words\r\n...\r\nVisible body",
        "---\n \n---\nVisible body",
    ] {
        assert_eq!(count_words(markdown).unwrap(), 2, "{markdown:?}");
    }
    assert_eq!(count_words("---\ntitle: Hidden\n---").unwrap(), 0);
    assert_eq!(count_words("---\n---").unwrap(), 0);
}

#[test]
fn does_not_recognize_nonexact_initial_delimiter() {
    for (markdown, expected) in [
        ("# A chapter\n\nWords in the body.", 6),
        ("\n---\ntitle: visible\n---\nBody", 3),
        ("--- trailing\ntitle: visible\n---\nBody", 4),
    ] {
        assert_eq!(count_words(markdown).unwrap(), expected, "{markdown:?}");
    }
}

#[test]
fn rejects_invalid_frontmatter_without_panicking() {
    for markdown in [
        "---\ntitle: [unterminated\n---\nBody",
        "---\n- a\n- sequence\n---\nBody",
        "---\na scalar\n---\nBody",
        "---\ntitle: hidden\n--- # another document\ntitle: another\n---\nBody",
        "---\ntitle: Missing close\nBody",
        "---\ntitle: Not an exact close\n--- \nBody",
        "---\r\ntitle: Missing close\r\nBody",
        "---",
    ] {
        assert!(
            matches!(count_words(markdown), Err(ThreadmarkError::Parse(_))),
            "expected parse error for {markdown:?}"
        );
    }
}
