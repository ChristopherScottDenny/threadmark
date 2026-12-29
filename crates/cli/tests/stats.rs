#![allow(missing_docs)]

use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

static NEXT_DIR: AtomicU64 = AtomicU64::new(0);

struct TestDir(PathBuf);

impl TestDir {
    fn new() -> Self {
        let root = std::env::temp_dir();
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let sequence = NEXT_DIR.fetch_add(1, Ordering::Relaxed);
        let path = root.join(format!(
            "threadmark-stats-{}-{nanos}-{sequence}",
            std::process::id()
        ));
        fs::create_dir(&path).expect("create test directory");
        Self(path)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn run(dir: &Path, args: &[&str], input: Option<&[u8]>) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_threadmark"));
    command
        .current_dir(dir)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command.stdin(if input.is_some() {
        Stdio::piped()
    } else {
        Stdio::null()
    });
    let mut child = command.spawn().expect("start threadmark");
    if let Some(input) = input {
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input)
            .expect("write stdin");
    }
    child.wait_with_output().expect("wait for threadmark")
}

fn json(output: &Output) -> serde_json::Value {
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(output.stderr.is_empty(), "unexpected stderr");
    serde_json::from_slice(&output.stdout).expect("stdout is one JSON object")
}

fn assert_error(output: &Output, code: i32) {
    assert_eq!(output.status.code(), Some(code), "{output:?}");
    assert!(output.stdout.is_empty(), "error output must be on stderr");
    let message = String::from_utf8_lossy(&output.stderr);
    assert!(!message.trim().is_empty());
    assert!(!message.to_lowercase().contains("panicked"), "{message}");
}

#[test]
fn file_explicit_and_implicit_stdin_match_without_writes() {
    let dir = TestDir::new();
    let chapter = concat!(
        "---\ntitle: Hidden words\npov: \"[[Metadata]]\"\n---\n",
        "[[Elena]] [[Harbor]] [[Elena|friend]] [[Elena#chapter]] ",
        "[[elena]] ![[Harbor]] `[[Code]]` \\[[Escaped]]\n",
    );
    fs::write(dir.path().join("chapter.md"), chapter).unwrap();
    fs::write(dir.path().join("keep.txt"), b"keep").unwrap();
    let expected = serde_json::json!({
        "words": threadmark_core::parser::count_words(chapter).unwrap(),
        "wikilinks": 6,
        "unique_wikilinks": 3,
        "has_frontmatter": true
    });

    let file = json(&run(dir.path(), &["stats", "--json", "chapter.md"], None));
    let explicit = json(&run(
        dir.path(),
        &["stats", "--json", "-"],
        Some(chapter.as_bytes()),
    ));
    let implicit = json(&run(
        dir.path(),
        &["stats", "--json"],
        Some(chapter.as_bytes()),
    ));
    assert_eq!(file, expected);
    assert_eq!(explicit, expected);
    assert_eq!(implicit, expected);
    assert_eq!(
        fs::read(dir.path().join("chapter.md")).unwrap(),
        chapter.as_bytes()
    );
    assert_eq!(fs::read(dir.path().join("keep.txt")).unwrap(), b"keep");
    let mut names: Vec<_> = fs::read_dir(dir.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    names.sort();
    assert_eq!(names, ["chapter.md", "keep.txt"]);
}

#[test]
fn empty_frontmatter_only_and_body_only_inputs() {
    let dir = TestDir::new();
    for (input, words, wikilinks, unique, frontmatter) in [
        ("", 0, 0, 0, false),
        ("---\n---", 0, 0, 0, true),
        ("---\ntitle: Hidden\n...\n", 0, 0, 0, true),
        ("[[Elena]] [[Harbor]] [[Elena]]", 3, 3, 2, false),
    ] {
        let output = run(dir.path(), &["stats", "--json"], Some(input.as_bytes()));
        assert_eq!(
            json(&output),
            serde_json::json!({
                "words": words,
                "wikilinks": wikilinks,
                "unique_wikilinks": unique,
                "has_frontmatter": frontmatter,
            }),
            "{input:?}"
        );
    }
}

#[test]
fn crlf_and_lf_produce_identical_stats() {
    let dir = TestDir::new();
    for closing in ["---", "..."] {
        let lf = format!("---\ntitle: Hidden\n{closing}\n[[A]] [[A|again]]\n");
        let crlf = lf.replace('\n', "\r\n");
        let a = run(dir.path(), &["stats", "--json", "-"], Some(lf.as_bytes()));
        let b = run(dir.path(), &["stats", "--json", "-"], Some(crlf.as_bytes()));
        assert_eq!(json(&a), json(&b));
    }
}

#[test]
fn human_output_and_help_are_on_stdout() {
    let dir = TestDir::new();
    fs::write(
        dir.path().join("chapter.md"),
        "[[Elena]] [[Harbor]] [[Elena]]",
    )
    .unwrap();
    let output = run(dir.path(), &["stats", "chapter.md"], None);
    assert!(output.status.success());
    assert!(output.stderr.is_empty());
    let text = String::from_utf8(output.stdout).unwrap().to_lowercase();
    for label in ["words", "wikilinks", "unique", "frontmatter"] {
        assert!(text.contains(label), "missing {label}: {text}");
    }
    let help = run(dir.path(), &["stats", "--help"], None);
    assert!(help.status.success());
    assert!(help.stderr.is_empty());
    let text = String::from_utf8(help.stdout).unwrap().to_lowercase();
    assert!(text.contains("stdin") || text.contains("pipe"), "{text}");

    let version = run(dir.path(), &[], None);
    assert!(version.status.success());
    assert!(version.stderr.is_empty());
    assert!(String::from_utf8(version.stdout)
        .unwrap()
        .contains("Threadmark CLI v"));
}

#[test]
fn io_and_parse_failures_exit_one_without_panicking() {
    let dir = TestDir::new();
    fs::write(dir.path().join("non-utf8.md"), [0xff, 0xfe]).unwrap();
    fs::write(
        dir.path().join("invalid.md"),
        "---\ntitle: [broken\n---\nbody",
    )
    .unwrap();
    for path in ["missing.md", ".", "non-utf8.md", "invalid.md"] {
        assert_error(&run(dir.path(), &["stats", "--json", path], None), 1);
    }
    for input in [
        b"\xff".as_slice(),
        b"---\n- sequence\n---\nbody".as_slice(),
        b"---\ntitle: unclosed\nbody".as_slice(),
    ] {
        assert_error(&run(dir.path(), &["stats", "--json", "-"], Some(input)), 1);
    }
}

#[test]
fn invalid_arguments_are_usage_errors() {
    let dir = TestDir::new();
    for args in [
        &["stats", "--unknown"][..],
        &["stats", "one.md", "two.md"][..],
        &["not-a-command"][..],
    ] {
        assert_error(&run(dir.path(), args, None), 2);
    }
}

#[cfg(target_os = "linux")]
#[test]
fn stdout_write_failures_are_reported_without_panicking() {
    let output = Command::new(env!("CARGO_BIN_EXE_threadmark"))
        .args(["stats", "--json"])
        .stdin(Stdio::null())
        .stdout(fs::File::create("/dev/full").expect("open /dev/full"))
        .stderr(Stdio::piped())
        .output()
        .expect("start threadmark");
    assert_error(&output, 1);
}
