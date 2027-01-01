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
    let ids: std::collections::HashSet<_> = content
        .lines()
        .filter_map(|line| {
            line.strip_prefix("id: ")
                .or_else(|| line.strip_prefix("<!-- scene: ID: ")?.strip_suffix(" -->"))
        })
        .map(|id| uuid::Uuid::parse_str(id).expect("valid UUID"))
        .collect();
    assert_eq!(ids.len(), 5);
    assert!(!content.contains("\nbeats:"));
    assert!(content.contains("label: Establish the setting"));
    assert!(content.contains("label: The missed calls"));
    assert!(content.contains("doors.\n\n---\n\n<!-- scene: ID:"));
    assert!(!root.join("Scenes").exists());
    fs::write(&chapter, "My edits").unwrap();
    assert!(run(&args).status.success());
    assert_eq!(fs::read_to_string(chapter).unwrap(), "My edits");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn bundled_example_is_offline_and_never_replaces_a_draft() -> Result<(), Box<dyn std::error::Error>>
{
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("My Janus");
    let mut args = vec![
        "init".as_ref(),
        path.as_os_str(),
        "--with-example".as_ref(),
        "--json".as_ref(),
        "--dry-run".as_ref(),
    ];
    let preview = run(&args);
    assert!(preview.status.success());
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&preview.stdout)?["with_example"],
        true
    );
    assert!(!path.exists());
    args.pop();
    assert!(run(&args).status.success());
    assert!(path.join(".gitignore").is_file());
    assert!(path.join(".threadmark").is_dir());
    assert!(!path.join(".threadmark/config.json").exists());
    assert_eq!(fs::read_dir(path.join("Chapters"))?.count(), 5);
    assert_eq!(fs::read_dir(path.join("Plot Threads"))?.count(), 5);
    let book = threadmark_core::reorder::Book::load(&path)?;
    let groups = &book.outline().children;
    // The first group contains chapters outside acts.
    assert_eq!(
        groups.iter().map(|a| a.children.len()).collect::<Vec<_>>(),
        [0, 1, 3, 1]
    );
    let second = &groups[2].children[0];
    assert_eq!(second.label, "The Third Stair");
    assert_eq!(second.children[0].label, "Under the porch");
    assert_eq!(second.children[0].children[0].label, "The biscuit tin");
    assert!(run(&["validate".as_ref(), path.as_os_str()])
        .status
        .success());
    let chapters = threadmark_core::manuscript::chapters(&path, true)?;
    assert_eq!(chapters[0].title, "A Valid Signature");
    let mut ids = std::collections::HashSet::new();
    for chapter in chapters {
        assert!(!chapter.title.starts_with("Chapter "));
        assert!(!fs::read_to_string(path.join(&chapter.path))?.contains("<!-- beat-end:"));
        assert!(ids.insert(uuid::Uuid::parse_str(
            chapter.id.as_deref().ok_or("missing chapter ID")?
        )?));
        let scenes = chapter.scenes.ok_or("missing scenes")?;
        assert_eq!(scenes.len(), 2);
        for scene in scenes {
            assert!(!scene.title.contains(" | ID:"));
            assert!(ids.insert(uuid::Uuid::parse_str(
                scene.id.as_deref().ok_or("missing scene ID")?
            )?));
        }
    }
    for folder in ["Characters", "Places", "Items"] {
        for entry in fs::read_dir(path.join("StoryBible").join(folder))? {
            let text = fs::read_to_string(entry?.path())?;
            let (nav, _, _) = threadmark_core::parser::navigation_document(&text)?;
            assert!(ids.insert(uuid::Uuid::parse_str(
                nav.id.as_deref().ok_or("missing sheet ID")?
            )?));
        }
    }
    assert_eq!(ids.len(), 37);
    let chapter = path.join("Chapters/01.md");
    assert!(fs::read_to_string(&chapter)?.contains("The dead rarely asked for help"));
    fs::write(&chapter, "my edits")?;
    assert!(!run(&args).status.success());
    args.push("--dry-run".as_ref());
    assert!(!run(&args).status.success());
    assert_eq!(fs::read_to_string(chapter)?, "my edits");
    args.push("--with-example-chapter".as_ref());
    assert_eq!(run(&args).status.code(), Some(2));
    Ok(())
}
