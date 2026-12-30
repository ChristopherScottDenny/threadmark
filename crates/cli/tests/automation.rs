//! End-to-end automation against disposable, offline vaults.
mod common;
use common::TestVault;
use serde_json::Value;
use std::{fs, process::Command};

fn run(v: &TestVault, args: &[&str], code: i32) -> String {
    let out = Command::new(env!("CARGO_BIN_EXE_threadmark"))
        .args(args)
        .current_dir(v.0.join("Chapters"))
        .output()
        .unwrap();
    assert_eq!(out.status.code(), Some(code), "{args:?} {out:?}");
    if code == 0 {
        assert!(out.stderr.is_empty(), "{out:?}")
    }
    String::from_utf8(out.stdout).unwrap()
}
fn json(v: &TestVault, args: &[&str], code: i32) -> Value {
    let mut args = args.to_vec();
    args.push("--json");
    serde_json::from_str(&run(v, &args, code)).unwrap()
}
fn novel() -> TestVault {
    let v = TestVault::new();
    fs::write(v.0.join("Chapters/open.md"),"---\ntitle: Opening\nposition: 1\npov: Ada\n---\nAda ran home.\n\n> ---\n\n***\n\n<!-- scene: POV: Ada | Title: Arrival -->\n\nShe slept.").unwrap();
    fs::write(v.0.join("Chapters/10.md"), "The end.").unwrap();
    fs::write(v.0.join("Chapters/2.md"), "Night fell.").unwrap();
    v
}
#[test]
fn outline_and_search_follow_saved_changes() {
    let v = novel();
    let o = json(&v, &["outline", "--scenes"], 0);
    assert_eq!(o["chapters"][0]["title"], "Opening");
    assert_eq!(o["chapters"][1]["title"], "2");
    assert_eq!(o["chapters"][0]["scenes"][1]["title"], "Arrival");
    assert!(run(&v, &["outline", "..", "--scenes"], 0).contains("Arrival"));
    assert!(json(&v, &["outline"], 0)["chapters"][0]
        .get("scenes")
        .is_none());
    let s = json(&v, &["search", "..", "pov:Ada AND home"], 0);
    assert_eq!(s["files"][0]["path"], "Chapters/open.md");
    assert!(run(&v, &["search", "home"], 0).contains("Ada ran home"));
    fs::write(v.0.join("Chapters/open.md"), "Gone.").unwrap();
    assert_eq!(
        json(&v, &["search", "home"], 0)["files"],
        serde_json::json!([])
    );
    run(&v, &["search", "("], 2);
    fs::write(v.0.join("Chapters/bad.md"), "---\ntitle: [\n---\n").unwrap();
    assert_eq!(
        json(&v, &["search", "Gone"], 3)["skipped"][0],
        "Chapters/bad.md"
    );
}
#[test]
fn validation_and_previews_leave_sources_alone() {
    let v = novel();
    let cache = v.0.join(".threadmark/index.sqlite");
    assert_eq!(json(&v, &["validate"], 0)["documents"], 3);
    assert!(run(&v, &["validate"], 0).contains("checked 3"));
    json(&v, &["index", "rebuild", "--dry-run"], 0);
    assert!(!cache.exists());
    let file = v.0.join("Chapters/open.md");
    let before = fs::read(&file).unwrap();
    json(
        &v,
        &[
            "goal",
            "set",
            "--chapter",
            "open.md",
            "--words",
            "50",
            "--dry-run",
        ],
        0,
    );
    assert_eq!(fs::read(&file).unwrap(), before);
    json(&v, &["init", "new", "--dry-run"], 0);
    assert!(!v.0.join("Chapters/new").exists());
    for name in ["a", "b"] {
        fs::write(
            v.0.join(format!("Chapters/{name}.md")),
            "---\nid: shared\n---\n",
        )
        .unwrap()
    }
    fs::write(v.0.join("book.yaml"), "title: [").unwrap();
    fs::write(
        v.0.join("StoryBible/Places/Port.md"),
        "---\naliases: 22\n---\n",
    )
    .unwrap();
    let r = json(&v, &["validate"], 3);
    assert_eq!(r["document_errors"].as_array().unwrap().len(), 3, "{r}");
    assert!(!cache.exists());
}
#[test]
fn export_all_formats_and_protect_existing_files() {
    let v = novel();
    // A rule inside a quote is not a scene break and the PDF layout rejects it.
    let existing = v.0.join("Chapters/previous.pdf");
    fs::write(&existing, b"previous").unwrap();
    run(&v, &["export", "-o", "previous.pdf", "--force"], 1);
    assert_eq!(fs::read(existing).unwrap(), b"previous");
    fs::write(
        v.0.join("Chapters/open.md"),
        "Ada ran home.\n\n***\n\nShe slept.",
    )
    .unwrap();
    for (ext, magic) in [("docx", "PK"), ("epub", "PK"), ("pdf", "%PDF")] {
        let filename = format!("novel.{ext}");
        let path = v.0.join("Chapters").join(&filename);
        let args = ["export", "--format", ext, "--output", &filename];
        let result = json(&v, &args, 0);
        let bytes = fs::read(&path).unwrap();
        assert!(bytes.starts_with(magic.as_bytes()));
        assert_eq!(result["bytes"], bytes.len());
        assert_eq!(result["chapters"], 3);
        run(&v, &args, 1);
        assert_eq!(fs::read(path).unwrap(), bytes);
    }
    let r = json(
        &v,
        &[
            "export",
            "..",
            "-o",
            "copy.docx",
            "--chapter",
            "Chapters/2.md",
            "--preset",
            "reading-copy",
            "--dry-run",
        ],
        0,
    );
    assert_eq!(r["chapters"], 1);
    assert!(!v.0.join("Chapters/copy.docx").exists());
    assert!(run(
        &v,
        &["export", "-o", "novel.docx", "--force", "--title-page"],
        0
    )
    .contains("Wrote"));
    run(&v, &["export", "-o", "open.md", "--force"], 2);
    run(&v, &["export", "-o", "copy.pdf", "--format", "docx"], 2);
    run(&v, &["export", "-o", "copy.pdf", "--title-page"], 2);
    run(
        &v,
        &[
            "export",
            "-o",
            "copy.pdf",
            "--chapter",
            "Chapters/missing.md",
        ],
        1,
    );
}
#[test]
fn proofing_respects_vocabulary_and_omits_yaml() {
    let v = TestVault::new();
    fs::write(
        v.0.join("Chapters/story.md"),
        "---\ntitle: Zzqvornix\n---\nZzqvornix walked home.",
    )
    .unwrap();
    let r = json(&v, &["lint"], 3);
    assert!(r["findings"]
        .as_array()
        .unwrap()
        .iter()
        .any(|f| f["category"] == "Spelling"
            && f["start"] == 0
            && f["text"] == "Zzqvornix walked home."));
    fs::write(v.0.join(".threadmark/dictionary.txt"), "Zzqvornix\n").unwrap();
    assert!(run(&v, &["lint", "--dialect", "UK"], 0).contains("0 findings"));
    fs::write(v.0.join(".threadmark/dictionary.txt"), "").unwrap();
    fs::write(
        v.0.join("StoryBible/Characters/Ada.md"),
        "---\ntitle: Ada\naliases: [Zzqvornix]\n---\n",
    )
    .unwrap();
    assert_eq!(json(&v, &["lint"], 0)["findings"], serde_json::json!([]));
}
#[test]
fn completions_and_history() {
    let v = novel();
    for shell in ["bash", "zsh", "fish", "powershell"] {
        assert!(run(&v, &["completions", shell], 0).contains("outline"));
    }
    assert!(json(&v, &["history", "status"], 0)["files"].is_array());
    assert!(json(&v, &["history", "diff"], 0)["diffs"].is_array());
    assert_eq!(
        json(&v, &["history", "snapshot", "-m", "Draft", "--dry-run"], 0)["dry_run"],
        true
    );
    assert!(git2::Repository::open(&v.0).unwrap().head().is_err());
}
