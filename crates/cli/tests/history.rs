//! History commands against isolated local repositories.
mod common;
use common::TestVault;
use std::{fs, process::Command};

fn history(vault: &TestVault, args: &[&str], code: i32) -> String {
    let out = Command::new(env!("CARGO_BIN_EXE_threadmark"))
        .current_dir(&vault.0)
        .arg("history")
        .args(args)
        .output()
        .unwrap();
    assert_eq!(out.status.code(), Some(code), "{out:?}");
    String::from_utf8(if code == 0 { out.stdout } else { out.stderr })
        .unwrap()
        .trim()
        .to_owned()
}

#[test]
fn snapshot_resets_status_and_word_diff() {
    let vault = TestVault::new();
    let file = vault.0.join("chapter.md");
    fs::write(&file, "First draft\n").unwrap();
    assert!(history(&vault, &["status", "--vault", "."], 0).contains("Added\tchapter.md"));
    // The first status command initializes the vault repository.
    let repo = git2::Repository::open(&vault.0).unwrap();
    let mut config = repo.config().unwrap();
    config.set_str("user.name", "Threadmark Tests").unwrap();
    config
        .set_str("user.email", "tests@example.invalid")
        .unwrap();
    assert!(
        history(&vault, &["snapshot", "-m", "Initial draft"], 0).starts_with("Created snapshot ")
    );
    assert_eq!(history(&vault, &["status"], 0), "No changes");
    assert_eq!(
        history(&vault, &["diff"], 0),
        "No Markdown word-count changes"
    );
    assert!(history(&vault, &["snapshot", "--message", "Empty"], 2).contains("no changes"));
    fs::write(&file, "New draft here\n").unwrap();
    assert_eq!(history(&vault, &["status"], 0), "Modified\tchapter.md");
    assert!(history(&vault, &["diff"], 0).contains("words\tchapter.md"));
    fs::remove_file(file).unwrap();
    assert_eq!(history(&vault, &["status"], 0), "Deleted\tchapter.md");
    assert_eq!(history(&vault, &["diff"], 0), "+0 -2 words\tchapter.md");
}

#[test]
fn history_validates_options() {
    let vault = TestVault::new();
    assert!(history(&vault, &["--help"], 0).contains("snapshot"));
    for (args, expected) in [
        (&[][..], "Usage:"),
        (&["bogus"], "unrecognized subcommand"),
        (&["status", "--vault"], "a value is required"),
        (
            &["status", "--vault", ".", "--vault", "."],
            "cannot be used multiple times",
        ),
        (&["diff", "-m", "x"], "unexpected argument"),
        (&["snapshot"], "--message"),
        (&["snapshot", "-m"], "a value is required"),
        (
            &["snapshot", "-m", "x", "--message", "y"],
            "cannot be used multiple times",
        ),
        (&["status", "--bogus"], "unexpected argument"),
    ] {
        assert!(history(&vault, args, 2).contains(expected), "{args:?}");
    }
}
