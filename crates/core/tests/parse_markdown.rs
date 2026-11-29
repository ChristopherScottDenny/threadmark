use threadmark_core::parser::parse_markdown;

#[test]
fn extracts_body_targets_in_order_without_changing_content() {
    let markdown = "---\ntitle: \"[[Hidden]]\"\n---\n[[Elena]] visits [[Blackwood Harbor|the harbor]].\n[[Elena]]\n";
    let document = parse_markdown(markdown);

    assert_eq!(document.content, markdown);
    assert_eq!(
        document.body,
        "[[Elena]] visits [[Blackwood Harbor|the harbor]].\n[[Elena]]\n"
    );
    assert_eq!(document.wikilinks, ["Elena", "Blackwood Harbor", "Elena"]);
}

#[test]
fn recognizes_frontmatter_delimiters_without_rewriting_body() {
    for (markdown, body) in [
        (
            "---\r\nkey: \"[[Hidden]]\"\r\n...\r\n\r\n[[Visible]]\r\n",
            "\r\n[[Visible]]\r\n",
        ),
        ("---\ninvalid: [yaml\n---\n[[Visible]]", "[[Visible]]"),
        ("---\nkey: value\n---", ""),
        ("\n---\n[[Visible]]\n---", "\n---\n[[Visible]]\n---"),
        ("---\n[[Visible]]", "---\n[[Visible]]"),
    ] {
        let document = parse_markdown(markdown);
        assert_eq!(document.content, markdown);
        assert_eq!(document.body, body);
        assert_eq!(
            document.wikilinks,
            if body.contains("[[Visible]]") {
                vec!["Visible"]
            } else {
                vec![]
            }
        );
    }
}

#[test]
fn handles_empty_unclosed_nested_and_unicode_links() {
    let markdown = "[[]] [[ |label]] [[  東京  |display|extra]] [[broken [[Elena]] [[unfinished";
    let document = parse_markdown(markdown);

    assert_eq!(document.body, markdown);
    assert_eq!(document.wikilinks, ["東京", "Elena"]);
}

#[test]
fn scans_raw_body_text_and_does_not_join_lines() {
    let markdown = "`[[Code]]` <span>[[HTML]]</span>\n[[not\none]] [[Next]]";
    let document = parse_markdown(markdown);

    assert_eq!(document.wikilinks, ["Code", "HTML", "Next"]);
}
