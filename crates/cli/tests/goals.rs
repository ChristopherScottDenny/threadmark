#![allow(missing_docs)]

use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Output},
    sync::atomic::{AtomicUsize, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

static NEXT_ID: AtomicUsize = AtomicUsize::new(0);

struct TestVault(PathBuf);
impl TestVault {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "threadmark-cli-goals-{}-{}-{}",
            std::process::id(),
            NEXT_ID.fetch_add(1, Ordering::Relaxed),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        threadmark_core::Vault::init(&path).unwrap();
        Self(path)
    }
}
impl Drop for TestVault {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn run(vault: &Path, args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_threadmark"))
        .arg("goal")
        .arg(args[0])
        .arg(vault)
        .args(&args[1..])
        .output()
        .unwrap()
}

fn success(output: &Output) {
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn cli_sets_reports_and_clears_goals() {
    let vault = TestVault::new();
    let path = vault.0.join("Chapters/one.md");
    let body = "Alpha beta gamma delta.\n";
    fs::write(&path, format!("---\ntitle: First\n---\n{body}")).unwrap();
    success(&run(
        &vault.0,
        &["set", "--words", "80000", "--minutes", "320"],
    ));
    success(&run(
        &vault.0,
        &[
            "set",
            "--chapter",
            "one.md",
            "--words",
            "2",
            "--seconds",
            "8",
        ],
    ));
    assert!(fs::read_to_string(&path).unwrap().ends_with(body));
    let output = run(&vault.0, &["show", "--json"]);
    success(&output);
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(json["wpm"], 240.0);
    assert_eq!(json["vault"]["word_goal"]["target"], 80000);
    assert_eq!(json["vault"]["reading_goal"]["target"], 19200);
    assert_eq!(json["chapters"][0]["progress"]["word_goal"]["over"], 2);
    assert_eq!(
        json["chapters"][0]["progress"]["word_goal"]["percent"],
        200.0
    );
    assert_eq!(json["chapters"][0]["progress"]["reading_seconds"], 1);
    let output = run(&vault.0, &["show"]);
    success(&output);
    assert!(String::from_utf8_lossy(&output.stdout).contains("over by 2"));
    success(&run(&vault.0, &["clear", "--chapter", "one.md"]));
    let output = run(&vault.0, &["show", "--chapter", "one.md"]);
    success(&output);
    assert!(String::from_utf8_lossy(&output.stdout).contains("no goal set"));
}

#[test]
fn invalid_input_fails_without_modifications() {
    let vault = TestVault::new();
    let path = vault.0.join("Chapters/one.md");
    fs::write(&path, "body").unwrap();
    for args in [
        vec!["set", "--words", "0"],
        vec!["set", "--words", "-1"],
        vec!["set", "--words", "no"],
        vec!["set", "--wpm", "0"],
        vec!["set", "--chapter", "missing.md", "--words", "5"],
    ] {
        assert!(!run(&vault.0, &args).status.success());
        assert_eq!(fs::read_to_string(&path).unwrap(), "body");
        assert!(!vault.0.join("book.yaml").exists());
    }
    fs::write(vault.0.join("book.yaml"), "writing_goals: [").unwrap();
    assert!(!run(&vault.0, &["show"]).status.success());
    assert!(!run(&vault.0, &["set", "--words", "5"]).status.success());
    assert_eq!(
        fs::read_to_string(vault.0.join("book.yaml")).unwrap(),
        "writing_goals: ["
    );
}
