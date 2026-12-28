#![allow(missing_docs)]

use std::{fs, process::Command};

fn run(args: &[&std::ffi::OsStr]) -> std::process::Output {
    Command::new(env!("CARGO_BIN_EXE_threadmark"))
        .args(args)
        .output()
        .unwrap()
}

fn temp(name: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!("threadmark-cli-init-{}-{name}", std::process::id()))
}

#[test]
fn init_creates_nested_vault_and_is_idempotent() {
    let root = temp("nested");
    let _ = fs::remove_dir_all(&root);
    let vault = root.join("a/my-novel");

    let out = run(&["init".as_ref(), vault.as_os_str()]);
    assert!(out.status.success(), "{out:?}");
    assert_eq!(
        String::from_utf8_lossy(&out.stdout).trim(),
        vault.display().to_string()
    );
    for dir in [
        "Chapters",
        "StoryBible/Characters",
        "StoryBible/Places",
        "StoryBible/Items",
        ".threadmark",
    ] {
        assert!(vault.join(dir).is_dir(), "{dir}");
    }
    assert!(fs::read_to_string(vault.join(".gitignore"))
        .unwrap()
        .contains(".threadmark/"));

    fs::write(vault.join("Chapters/01.md"), "keep me").unwrap();
    let out = run(&["init".as_ref(), vault.as_os_str()]);
    assert!(out.status.success());
    assert_eq!(
        fs::read_to_string(vault.join("Chapters/01.md")).unwrap(),
        "keep me"
    );
    let ignore = fs::read_to_string(vault.join(".gitignore")).unwrap();
    assert_eq!(ignore.matches(".threadmark/").count(), 1);

    let goal = run(&["goal".as_ref(), "show".as_ref(), vault.as_os_str()]);
    assert!(goal.status.success(), "{goal:?}");
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn init_usage_and_io_errors() {
    assert_eq!(run(&["init".as_ref()]).status.code(), Some(2));
    assert_eq!(
        run(&["init".as_ref(), "a".as_ref(), "b".as_ref()])
            .status
            .code(),
        Some(2)
    );
    assert_eq!(
        run(&["init".as_ref(), "--bogus".as_ref()]).status.code(),
        Some(2)
    );

    let file = temp("file");
    fs::write(&file, "x").unwrap();
    let out = run(&["init".as_ref(), file.as_os_str()]);
    assert_eq!(out.status.code(), Some(1));
    fs::remove_file(&file).unwrap();
}

#[test]
fn example_chapter_preserves_edits_on_reinitialization() {
    let root = temp("example");
    let args = [
        "init".as_ref(),
        root.as_os_str(),
        "--with-example-chapter".as_ref(),
    ];
    assert!(run(&args).status.success());
    let chapter = root.join("Chapters/chapter-001.md");
    let content = fs::read_to_string(&chapter).unwrap();
    assert!(content.contains("id: chapter-001"));
    assert!(!content.contains("\nbeats:"));
    assert!(content.contains("<!-- beat: Establish the setting |"));
    assert!(content.contains("<!-- beat: The missed calls |"));
    assert!(content.contains("doors.\n\n---\n\n<!-- beat:"));
    assert!(!root.join("Scenes").exists());
    fs::write(&chapter, "My edits").unwrap();
    assert!(run(&args).status.success());
    assert_eq!(fs::read_to_string(chapter).unwrap(), "My edits");
    fs::remove_dir_all(root).unwrap();
}
