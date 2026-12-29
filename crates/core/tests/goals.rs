#![allow(missing_docs)]

use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicUsize, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};
use threadmark_core::{
    goals::{self, GoalClear, GoalUpdate},
    Vault,
};

static NEXT_ID: AtomicUsize = AtomicUsize::new(0);

struct TestVault(PathBuf);
impl TestVault {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "threadmark-goals-{}-{}-{}",
            std::process::id(),
            NEXT_ID.fetch_add(1, Ordering::Relaxed),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        Vault::init(&path).unwrap();
        Self(path)
    }
}
impl Drop for TestVault {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn persists_goals_preserves_body_and_computes_progress() {
    let vault = TestVault::new();
    let path = vault.0.join("Chapters/one.md");
    let body = "One two three four five six seven eight nine ten.\r\n";
    fs::write(
        &path,
        format!("---\r\ntitle: One\r\nextra:\r\n  value: true\r\n---\r\n{body}"),
    )
    .unwrap();
    fs::write(vault.0.join("Chapters/two.md"), "eleven twelve").unwrap();
    fs::write(
        vault.0.join("book.yaml"),
        "title: Novel\nextra: [one, two]\n",
    )
    .unwrap();
    goals::change(
        &vault.0,
        None,
        GoalUpdate {
            words: Some(8),
            seconds: Some(2),
            wpm: None,
        },
        GoalClear::default(),
    )
    .unwrap();
    goals::change(
        &vault.0,
        Some("one.md".as_ref()),
        GoalUpdate {
            words: Some(5),
            seconds: Some(10),
            wpm: None,
        },
        GoalClear::default(),
    )
    .unwrap();
    let chapter = fs::read_to_string(&path).unwrap();
    assert!(chapter.ends_with(body));
    assert!(chapter.contains("title: One"));
    assert!(chapter.contains("value: true"));
    let report = goals::report(&vault.0).unwrap();
    assert_eq!(report.vault.words, 12);
    assert_eq!(report.vault.reading_seconds, 3);
    assert_eq!(report.vault.word_goal.as_ref().unwrap().over, 4);
    assert_eq!(report.vault.word_goal.as_ref().unwrap().percent, 150.0);
    assert_eq!(report.chapters[0].progress.reading_seconds, 3);
    assert_eq!(
        report.chapters[0].progress.word_goal.as_ref().unwrap().over,
        5
    );
    assert_eq!(
        report.chapters[0]
            .progress
            .reading_goal
            .as_ref()
            .unwrap()
            .remaining,
        7
    );
    assert!(report.chapters[1].progress.word_goal.is_none());
    goals::change(
        &vault.0,
        None,
        GoalUpdate {
            wpm: Some(120.0),
            ..Default::default()
        },
        GoalClear::default(),
    )
    .unwrap();
    assert_eq!(
        goals::report(&vault.0).unwrap().chapters[0]
            .progress
            .reading_seconds,
        5
    );
    fs::remove_dir_all(vault.0.join(".threadmark")).unwrap();
    assert_eq!(goals::report(&vault.0).unwrap().vault.words, 12);
    goals::change(
        &vault.0,
        Some("one.md".as_ref()),
        GoalUpdate::default(),
        GoalClear {
            words: true,
            seconds: true,
            wpm: false,
        },
    )
    .unwrap();
    assert!(goals::report(&vault.0).unwrap().chapters[0]
        .progress
        .word_goal
        .is_none());
    assert!(fs::read_to_string(path).unwrap().ends_with(body));
}

#[test]
fn invalid_configuration_never_writes() {
    let vault = TestVault::new();
    let chapter = vault.0.join("Chapters/one.md");
    for text in [
        "---\nwriting_goals: {words: 0}\n---\nbody",
        "---\nwriting_goals: {words: nope}\n---\nbody",
        "---\nwriting_goals: [\n---\nbody",
        "---\ntitle: missing closing delimiter\nbody",
    ] {
        fs::write(&chapter, text).unwrap();
        assert!(goals::report(&vault.0).is_err());
        assert!(goals::change(
            &vault.0,
            Some("one.md".as_ref()),
            GoalUpdate {
                words: Some(9),
                ..Default::default()
            },
            GoalClear::default()
        )
        .is_err());
        assert_eq!(fs::read_to_string(&chapter).unwrap(), text);
    }

    fs::write(&chapter, "body").unwrap();
    fs::write(vault.0.join("book.yaml"), "writing_goals: {wpm: -1}").unwrap();
    assert!(goals::report(&vault.0).is_err());
    assert!(goals::change(
        &vault.0,
        None,
        GoalUpdate {
            words: Some(100),
            ..Default::default()
        },
        GoalClear::default()
    )
    .is_err());
    assert_eq!(
        fs::read_to_string(vault.0.join("book.yaml")).unwrap(),
        "writing_goals: {wpm: -1}"
    );
}

#[test]
fn rejects_invalid_goal_shapes_and_values() {
    let vault = TestVault::new();
    let book = vault.0.join("book.yaml");
    for text in [
        "title: Novel\n---\nother: document\n",
        "writing_goals: []\n",
        "writing_goals: {words: 1.5}\n",
        "writing_goals: {wpm: fast}\n",
        "writing_goals: {wpm: .nan}\n",
    ] {
        fs::write(&book, text).unwrap();
        assert!(goals::report(&vault.0).is_err(), "accepted {text:?}");
        assert!(goals::change(
            &vault.0,
            None,
            GoalUpdate {
                words: Some(100),
                ..Default::default()
            },
            GoalClear::default()
        )
        .is_err());
        assert_eq!(fs::read_to_string(&book).unwrap(), text);
    }

    fs::remove_file(&book).unwrap();
    let chapter = vault.0.join("Chapters/one.md");
    for text in [
        "---\nwriting_goals: {wpm: 150}\n---\nbody\n",
        "---\nwriting_goals: true\n---\nbody\n",
    ] {
        fs::write(&chapter, text).unwrap();
        assert!(goals::report(&vault.0).is_err(), "accepted {text:?}");
        assert!(goals::change(
            &vault.0,
            Some("one.md".as_ref()),
            GoalUpdate {
                words: Some(9),
                ..Default::default()
            },
            GoalClear::default()
        )
        .is_err());
        assert_eq!(fs::read_to_string(&chapter).unwrap(), text);
    }
}

#[test]
fn rejects_invalid_updates_and_wpm_on_chapters_without_writing() {
    let vault = TestVault::new();
    let book = vault.0.join("book.yaml");
    fs::write(&book, "title: Novel\n").unwrap();

    let invalid_updates = [
        GoalUpdate {
            words: Some(0),
            ..Default::default()
        },
        GoalUpdate {
            words: Some(u64::MAX),
            ..Default::default()
        },
        GoalUpdate {
            seconds: Some(0),
            ..Default::default()
        },
        GoalUpdate {
            wpm: Some(0.0),
            ..Default::default()
        },
        GoalUpdate {
            wpm: Some(f64::NAN),
            ..Default::default()
        },
        GoalUpdate {
            wpm: Some(f64::INFINITY),
            ..Default::default()
        },
    ];
    for update in invalid_updates {
        assert!(goals::change(&vault.0, None, update, GoalClear::default()).is_err());
        assert_eq!(fs::read_to_string(&book).unwrap(), "title: Novel\n");
    }

    let chapter = vault.0.join("Chapters/one.md");
    fs::write(&chapter, "chapter body\n").unwrap();
    assert!(goals::change(
        &vault.0,
        Some("one.md".as_ref()),
        GoalUpdate {
            wpm: Some(120.0),
            ..Default::default()
        },
        GoalClear::default()
    )
    .is_err());
    assert!(goals::change(
        &vault.0,
        Some("one.md".as_ref()),
        GoalUpdate::default(),
        GoalClear {
            wpm: true,
            ..Default::default()
        }
    )
    .is_err());
    assert_eq!(fs::read_to_string(chapter).unwrap(), "chapter body\n");
}

#[test]
fn chapter_updates_add_frontmatter_preserve_body_and_skip_noop_writes() {
    let vault = TestVault::new();
    let chapter = vault.0.join("Chapters/one.md");
    let body = "A chapter without frontmatter.\r\n";
    fs::write(&chapter, body).unwrap();

    let update = GoalUpdate {
        words: Some(100),
        seconds: Some(30),
        ..Default::default()
    };
    goals::change(
        &vault.0,
        Some("one.md".as_ref()),
        update,
        GoalClear::default(),
    )
    .unwrap();
    let updated = fs::read_to_string(&chapter).unwrap();
    assert!(updated.starts_with("---\nwriting_goals:"));
    assert!(updated.ends_with(body));

    goals::change(
        &vault.0,
        Some("one.md".as_ref()),
        GoalUpdate {
            words: Some(100),
            seconds: Some(30),
            ..Default::default()
        },
        GoalClear::default(),
    )
    .unwrap();
    assert_eq!(fs::read_to_string(&chapter).unwrap(), updated);

    goals::change(
        &vault.0,
        Some("one.md".as_ref()),
        GoalUpdate::default(),
        GoalClear {
            words: true,
            seconds: true,
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        fs::read_to_string(chapter).unwrap(),
        format!("---\n{{}}\n---\n{body}")
    );
}

#[test]
fn clearing_vault_wpm_removes_the_override_and_empty_updates_do_not_create_a_book() {
    let vault = TestVault::new();
    let book = vault.0.join("book.yaml");
    fs::write(&book, "writing_goals: {wpm: 120}\n").unwrap();
    assert_eq!(goals::report(&vault.0).unwrap().wpm, 120.0);

    goals::change(
        &vault.0,
        None,
        GoalUpdate::default(),
        GoalClear {
            wpm: true,
            ..Default::default()
        },
    )
    .unwrap();
    assert!(!fs::read_to_string(&book).unwrap().contains("writing_goals"));
    assert_eq!(goals::report(&vault.0).unwrap().wpm, goals::DEFAULT_WPM);

    fs::remove_file(book).unwrap();
    goals::change(&vault.0, None, GoalUpdate::default(), GoalClear::default()).unwrap();
    assert!(!vault.0.join("book.yaml").exists());
}

#[test]
fn report_ignores_non_markdown_files_and_requires_existing_chapter_files() {
    let vault = TestVault::new();
    fs::write(vault.0.join("book.yaml"), "  \n").unwrap();
    fs::write(vault.0.join("Chapters/one.md"), "one two three").unwrap();
    fs::write(vault.0.join("Chapters/notes.txt"), "ignored words").unwrap();
    fs::create_dir(vault.0.join("Chapters/subdirectory")).unwrap();

    let report = goals::report(&vault.0).unwrap();
    assert_eq!(report.chapters.len(), 1);
    assert_eq!(report.chapters[0].path, "Chapters/one.md");
    assert_eq!(report.vault.words, 3);

    goals::change(
        &vault.0,
        Some(PathBuf::from("Chapters/one.md").as_path()),
        GoalUpdate::default(),
        GoalClear::default(),
    )
    .unwrap();

    for invalid_path in [
        PathBuf::from("one.txt"),
        PathBuf::from("missing.md"),
        PathBuf::from("Chapters/subdirectory/one.md"),
    ] {
        assert!(goals::change(
            &vault.0,
            Some(&invalid_path),
            GoalUpdate {
                words: Some(5),
                ..Default::default()
            },
            GoalClear::default()
        )
        .is_err());
    }
}

#[test]
fn explicit_yaml_tags_are_not_discarded_by_goal_updates() {
    let vault = TestVault::new();
    let path = vault.0.join("Chapters/tagged.md");
    let original = "---\ncustom: !example value\n---\nBody\n";
    fs::write(&path, original).unwrap();
    assert!(goals::change(
        &vault.0,
        Some("tagged.md".as_ref()),
        GoalUpdate {
            words: Some(5),
            ..Default::default()
        },
        GoalClear::default()
    )
    .is_err());
    assert_eq!(fs::read_to_string(path).unwrap(), original);
}

#[test]
fn absent_goals_and_invalid_paths() {
    let vault = TestVault::new();
    fs::write(vault.0.join("Chapters/one.md"), "hello world").unwrap();
    let report = goals::report(&vault.0).unwrap();
    assert_eq!(report.wpm, 240.0);
    assert_eq!(report.vault.words, 2);
    assert!(report.vault.word_goal.is_none());
    assert!(goals::report(&vault.0.join("Chapters")).is_err());
    assert!(goals::change(
        &vault.0,
        Some("../outside.md".as_ref()),
        GoalUpdate {
            words: Some(5),
            ..Default::default()
        },
        GoalClear::default()
    )
    .is_err());
    assert!(!vault.0.join("book.yaml").exists());
}

#[cfg(unix)]
#[test]
fn book_symlink_is_rejected_without_writing_its_target() {
    use std::os::unix::fs::symlink;
    let vault = TestVault::new();
    let target = vault.0.join("other.yaml");
    fs::write(&target, "title: unchanged\n").unwrap();
    symlink(&target, vault.0.join("book.yaml")).unwrap();
    assert!(goals::change(
        &vault.0,
        None,
        GoalUpdate {
            words: Some(50),
            ..Default::default()
        },
        GoalClear::default()
    )
    .is_err());
    assert_eq!(fs::read_to_string(target).unwrap(), "title: unchanged\n");
}

#[cfg(unix)]
#[test]
fn chapter_symlink_outside_vault_is_rejected() {
    use std::os::unix::fs::symlink;

    let vault = TestVault::new();
    let target = vault.0.join("outside.md");
    fs::write(&target, "do not modify").unwrap();
    symlink(&target, vault.0.join("Chapters/linked.md")).unwrap();

    assert!(goals::change(
        &vault.0,
        Some("linked.md".as_ref()),
        GoalUpdate {
            words: Some(50),
            ..Default::default()
        },
        GoalClear::default()
    )
    .is_err());
    assert!(goals::report(&vault.0).is_err());
    assert_eq!(fs::read_to_string(target).unwrap(), "do not modify");
}

#[cfg(unix)]
#[test]
fn goal_updates_preserve_file_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let vault = TestVault::new();
    let chapter = vault.0.join("Chapters/one.md");
    let book = vault.0.join("book.yaml");
    fs::write(&chapter, "chapter body").unwrap();
    fs::write(&book, "title: Novel\n").unwrap();
    fs::set_permissions(&chapter, fs::Permissions::from_mode(0o640)).unwrap();
    fs::set_permissions(&book, fs::Permissions::from_mode(0o600)).unwrap();

    goals::change(
        &vault.0,
        Some("one.md".as_ref()),
        GoalUpdate {
            words: Some(10),
            ..Default::default()
        },
        GoalClear::default(),
    )
    .unwrap();
    goals::change(
        &vault.0,
        None,
        GoalUpdate {
            words: Some(100),
            ..Default::default()
        },
        GoalClear::default(),
    )
    .unwrap();

    assert_eq!(
        fs::metadata(chapter).unwrap().permissions().mode() & 0o777,
        0o640
    );
    assert_eq!(
        fs::metadata(book).unwrap().permissions().mode() & 0o777,
        0o600
    );
}
