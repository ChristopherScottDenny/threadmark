//! Command-line checks for offline entity extraction.
use std::process::Command;

fn ner() -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_threadmark"));
    command
        .arg("ner")
        .env("THREADMARK_SETTINGS", "tests/fixtures/dictionary.toml");
    command
}

#[test]
fn dictionary_outputs_an_empty_list_without_matches() {
    let output = ner()
        .args(["tests/fixtures/plain.md", "--json"])
        .output()
        .unwrap();
    assert!(output.status.success(), "{:?}", output);
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&output.stdout).unwrap(),
        serde_json::json!([])
    );
}

#[test]
fn duplicate_json_flag_is_a_usage_error() {
    let output = ner()
        .args(["tests/fixtures/plain.md", "--json", "--json"])
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&output.stderr).contains("cannot be used multiple times"));
}
