//! Verify wikilink extraction behavior
use threadmark_core::parser::extract_wikilinks;

#[test]
fn code_blocks() {
    let empty: Vec<String> = vec![];
    assert_eq!(
        extract_wikilinks("`[[Code]]`"),
        empty,
        "Backticks: threadmark ignores inline code"
    );
    assert_eq!(
        extract_wikilinks("```\n[[Fenced]]\n```"),
        empty,
        "Fenced: threadmark ignores code fences"
    );
    assert_eq!(
        extract_wikilinks("    [[Indented]]"),
        empty,
        "Indented: threadmark ignores indented code"
    );
}

#[test]
fn whitespace_handling() {
    assert_eq!(
        extract_wikilinks("[[ Spaced ]]"),
        vec!["Spaced"],
        "Threadmark trims whitespace"
    );
    assert_eq!(
        extract_wikilinks("[[ Bob#Heading|label ]]"),
        vec!["Bob"],
        "Threadmark trims and strips fragments"
    );
}

#[test]
fn fragment_stripping() {
    assert_eq!(
        extract_wikilinks("[[Document#Heading]]"),
        vec!["Document"],
        "Fragments stripped"
    );
    let empty: Vec<String> = vec![];
    assert_eq!(
        extract_wikilinks("[[#Section]]"),
        empty,
        "Fragment-only targets become empty and are skipped"
    );
}

#[test]
fn embeds_included() {
    assert_eq!(
        extract_wikilinks("![[Image.png]]"),
        vec!["Image.png"],
        "Embeds ARE extracted by threadmark"
    );
    assert_eq!(
        extract_wikilinks("![[Harbor#Pier|view]]"),
        vec!["Harbor"],
        "Embed with fragment extracts document only"
    );
}

#[test]
fn escape_ignored() {
    let empty: Vec<String> = vec![];
    assert_eq!(
        extract_wikilinks("\\[[Escaped]]"),
        empty,
        "Threadmark honors backslash escapes"
    );
}
