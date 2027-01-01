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
    fs::write(v.0.join("Chapters/open.md"),"---\nid: opening\ntitle: Opening\nposition: 1\npov: Ada\n---\nAda ran home.\n\n> ---\n\n***\n\n<!-- scene: POV: Ada | Title: Arrival | ID: station -->\n\nShe slept.").unwrap();
    fs::write(v.0.join("Chapters/10.md"), "The end.").unwrap();
    fs::write(v.0.join("Chapters/2.md"), "Night fell.").unwrap();
    v
}
#[test]
fn outline_and_search_follow_saved_changes() {
    let v = novel();
    let o = json(&v, &["outline", "--scenes"], 0);
    assert_eq!(o["chapters"][0]["title"], "Opening");
    assert_eq!(o["chapters"][0]["id"], "opening");
    assert!(o["chapters"][0]["scenes"][0]["id"].is_null());
    assert_eq!(o["chapters"][0]["scenes"][1]["id"], "station");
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

#[test]
fn plot_shared_beats_round_trip() {
    let v = novel();
    let opening = v.0.join("Chapters/open.md");
    let before = fs::read_to_string(&opening).unwrap();
    json(&v, &["plot", "new-thread", "Test", "--dry-run"], 0);
    assert!(!v.0.join("Plot Threads").exists());
    let thread = json(&v, &["plot", "new-thread", "Mystery"], 0);
    let t = thread["id"].as_str().unwrap();
    // Write to the same directory using an explicit root after discovery.
    let other = json(
        &v,
        &[
            "plot",
            "--vault",
            "..",
            "new-thread",
            "Romance",
            "--color",
            "#cc4466",
        ],
        0,
    );
    let u = other["id"].as_str().unwrap();
    json(
        &v,
        &[
            "plot",
            "new-beat",
            "open.md",
            "Reveal",
            "--thread",
            t,
            "--dry-run",
        ],
        0,
    );
    assert_eq!(fs::read_to_string(&opening).unwrap(), before);
    let beat = json(
        &v,
        &[
            "plot",
            "new-beat",
            "open.md",
            "Reveal",
            "--thread",
            t,
            "--milestone",
            "development",
        ],
        0,
    );
    let b = beat["id"].as_str().unwrap();
    assert_eq!(json(&v, &["plot"], 0)["beats"][0]["scene"], 2);
    assert!(fs::read_to_string(&opening).unwrap().starts_with(&before));
    json(&v, &["plot", "link", u, b, "--milestone", "climax"], 0);
    json(
        &v,
        &[
            "plot",
            "edit-beat",
            b,
            "--details",
            "One\nTwo",
            "--status",
            "written",
        ],
        0,
    );
    json(
        &v,
        &["plot", "edit-thread", t, "--title", "Investigation"],
        0,
    );
    json(&v, &["move", "1.2.1", "2.1"], 0);
    let list = json(&v, &["plot", "--vault", ".."], 0);
    let item = &list["beats"][0];
    assert_eq!(item["chapter"], "Chapters/2.md");
    assert_eq!(item["details"], "One\nTwo");
    assert_eq!(item["status"], "written");
    for arc in list["threads"].as_array().unwrap() {
        assert_eq!(arc["beats"][0]["id"], b);
        assert_eq!(
            arc["beats"][0]["milestone"],
            if arc["id"] == t {
                "development"
            } else {
                "climax"
            }
        );
    }
    run(&v, &["validate"], 0);

    json(&v, &["plot", "unlink", u, b], 0);
    json(&v, &["plot", "remove-thread", u], 0);
    assert!(json(&v, &["plot", "list"], 0)["beats"][0]["end"].is_null());
    json(&v, &["plot", "remove-beat", b], 0);
    let result = json(&v, &["plot"], 0);
    assert_eq!(result["beats"], serde_json::json!([]));
    assert_eq!(result["threads"][0]["beats"], serde_json::json!([]));
}
#[test]
fn plot_link_preserves_identity_and_ignores_legacy_ends() {
    let v = novel();
    let path = v.0.join("Chapters/open.md");
    let beat_id = "7fe52f3b-8cb2-4092-9108-aebd97144652";
    let prose = format!("---\r\ntitle: Opening\r\nposition: 1\r\n---\r\n~~~\r\n<!-- beat: Code -->\r\n~~~\r\n\r\n<!-- beat:\r\nid: {beat_id}\r\nlabel: Discovery\r\ndetails: Notes\r\n-->\r\n");
    fs::write(&path, &prose).unwrap();
    let list = json(&v, &["plot"], 0);
    assert_eq!(list["beats"].as_array().unwrap().len(), 1);
    assert_eq!(list["beats"][0]["scene"], 1);
    assert_eq!(fs::read_to_string(&path).unwrap(), prose);
    let t = json(&v, &["plot", "new-thread", "Plot"], 0);
    let saved = json(
        &v,
        &[
            "plot",
            "link",
            t["id"].as_str().unwrap(),
            list["beats"][0]["reference"].as_str().unwrap(),
        ],
        0,
    );
    let id = saved["id"].as_str().unwrap();
    assert_eq!(id, beat_id);
    let text = fs::read_to_string(&path).unwrap();
    assert_eq!(text, prose);
    run(
        &v,
        &["plot", "move", id, "--start", "10.md", "--end", "open.md"],
        2,
    );
    assert_eq!(fs::read_to_string(&path).unwrap(), text);
    fs::write(&path, "<!-- beat-end: orphan -->").unwrap();
    assert_eq!(json(&v, &["plot"], 3)["beats"], serde_json::json!([]));
}

#[test]
fn plot_edits_desktop_files_and_preserves_extensions() {
    let v = novel();
    let path = v.0.join("Chapters/open.md");
    let folder = v.0.join("Plot Threads");
    fs::create_dir(&folder).unwrap();
    let thread = folder.join("Mystery.md");
    fs::write(&thread, "---\nid: arc\ntitle: Mystery\ncolor: '#112233'\ncustom: keep # preserved\nbeats:\n  - id: discovery\n    milestone: introduction\n---\nPrivate planning notes.\n").unwrap();
    let original = "First paragraph\n\n<!-- beat:\nid: discovery\nlabel: The discovery\ndetails: |-\n  Read the letters.\n  Check the seal.\ncharacters: [\"[[Elena]]\"]\ncustom: keep # preserved\n-->\n\nAfterwards.\n";
    fs::write(&path, original).unwrap();
    run(
        &v,
        &["plot", "edit-beat", "discovery", "--status", "in progress"],
        0,
    );
    run(
        &v,
        &[
            "plot",
            "link",
            "arc",
            "discovery",
            "--milestone",
            "turning-point",
        ],
        0,
    );
    let saved = fs::read_to_string(&path).unwrap();
    assert_eq!(
        saved,
        original.replace("\n-->", "\nstatus: in progress\n-->")
    );
    let arc = fs::read_to_string(thread).unwrap();
    assert!(arc.contains("custom: keep # preserved"));
    assert!(arc.ends_with("---\nPrivate planning notes.\n"));
    assert!(arc.contains("turning-point"));
    fs::write(v.0.join("Chapters/2.md"), original).unwrap();
    run(&v, &["validate"], 3);
    run(&v, &["plot", "remove-beat", "discovery"], 3);
    assert_eq!(fs::read_to_string(&path).unwrap(), saved);
}

#[test]
fn plot_rejects_hidden_markers_and_unsafe_paths() {
    let v = novel();
    let p = v.0.join("Chapters/10.md");
    fs::write(&p, "~~~\nexample").unwrap();
    run(&v, &["plot", "new-beat", "10.md", "Hidden"], 1);
    run(&v, &["plot", "new-beat", "../book.yaml", "Outside"], 1);
    run(&v, &["plot", "new-beat", "open.md", "Invalid -- marker"], 1);
    assert_eq!(fs::read_to_string(p).unwrap(), "~~~\nexample");
    assert!(!v.0.join("book.yaml").exists());
}

#[test]
fn scene_identity_is_unique_and_only_top_level_markers_count() {
    let v = novel();
    let path = v.0.join("Chapters/second.md");
    let example = "    <!-- scene: ID: station -->\n\n~~~\n<!-- scene: ID: station -->\n~~~\n\n> ***\n\n<!-- beat: Still first -->";
    fs::write(&path, example).unwrap();
    assert_eq!(json(&v, &["plot"], 0)["beats"][0]["scene"], 1);
    run(&v, &["validate"], 0);
    fs::write(&path, "<!-- scene: ID: station -->\n\nOther").unwrap();
    assert!(run(&v, &["validate"], 3).contains("duplicate id station"));
}

#[test]
fn chapter_health_reads_shared_preferences_without_writing() {
    let v = novel();
    let run_health = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_threadmark"))
            .arg("health")
            .args(args)
            .env("THREADMARK_SETTINGS", v.0.join("settings.toml"))
            .current_dir(&v.0)
            .output()
            .unwrap()
    };
    let report = || {
        let out = run_health(&["--json", "--chapter", "open.md"]);
        assert!(out.status.success(), "{out:?}");
        serde_json::from_slice::<Value>(&out.stdout).unwrap()
    };
    let initial = report();
    assert_eq!(initial["chapters"][0]["total"], 4);
    assert_eq!(initial["chapters"][0]["completed"], 1);
    assert!(!v.0.join("settings.health.json").exists());
    fs::write(
        v.0.join("StoryBible/Characters/ada.md"),
        "---\ntitle: Ada\n---\n",
    )
    .unwrap();
    assert_eq!(report()["chapters"][0]["completed"], 2);
    let settings = v.0.join("settings.health.json");
    fs::write(&settings, r#"{"enabled":true,"checks":["title","title"]}"#).unwrap();
    assert_eq!(report()["chapters"][0]["total"], 1);
    assert!(String::from_utf8_lossy(&run_health(&[]).stdout).contains("Chapters/2.md  0/1"));
    assert!(!run_health(&["--chapter", "../open.md"]).status.success());
    for (enabled, checks) in [(false, "[\"summary\"]"), (true, "[]")] {
        fs::write(
            &settings,
            format!(r#"{{"enabled":{enabled},"checks":{checks}}}"#),
        )
        .unwrap();
        assert_eq!(report()["chapters"], serde_json::json!([]));
    }
    fs::write(
        v.0.join("settings.toml"),
        "[chapter_health]\nchecks=['title','summary']\nenabled=false",
    )
    .unwrap();
    fs::create_dir_all(v.0.join(".threadmark")).unwrap();
    fs::write(
        v.0.join(".threadmark/settings.toml"),
        "[chapter_health]\nenabled=true",
    )
    .unwrap();
    assert_eq!(report()["chapters"][0]["total"], 2);
    assert!(!v.0.join(".threadmark/index.sqlite").exists());
}

#[test]
fn manuscript_moves_preserve_blocks_and_order() {
    let v = novel();
    let opening = v.0.join("Chapters/open.md");
    let night = v.0.join("Chapters/2.md");
    let original = fs::read_to_string(&opening).unwrap();
    let prose = format!("{original}\n\n<!-- beat: Bell -->\n\nSound.\n\n<!-- note: Keep -->\n\n<!-- beat: Sleep -->\n\nDream.");
    fs::write(&opening, &prose).unwrap();
    let preview = json(&v, &["move", "1.2.1", "2.1", "--dry-run"], 0);
    assert_eq!(preview["changed"].as_array().unwrap().len(), 2);
    assert_eq!(fs::read_to_string(&opening).unwrap(), prose);
    json(&v, &["move", "1.2.1", "2.1"], 0);
    assert_eq!(
        fs::read_to_string(&opening).unwrap(),
        format!("{original}\n\n<!-- beat: Sleep -->\n\nDream.")
    );
    let moved = fs::read_to_string(&night).unwrap();
    assert!(moved.contains("Night fell.\n\n<!-- beat: Bell -->\n\nSound.\n\n<!-- note: Keep -->"));
    json(&v, &["move", "1.2", "2.1"], 0);
    let scenes = fs::read_to_string(&night).unwrap();
    assert!(scenes.contains("ID: station"));
    assert!(scenes.find("Dream.").unwrap() < scenes.find("Night fell.").unwrap());
    assert!(!fs::read_to_string(&opening).unwrap().contains("She slept."));
    json(&v, &["move", "2", "1"], 0);
    let saved = fs::read_to_string(&opening).unwrap();
    assert!(saved.contains("position: 2\npov: Ada"));
    assert!(saved.contains("> ---"));
    let outline = json(&v, &["move"], 0);
    assert_eq!(
        outline["children"][0]["children"][0]["path"],
        "Chapters/2.md"
    );
    assert_eq!(
        outline["children"][0]["children"][0]["children"][1]["children"][0]["label"],
        "Bell"
    );
}

#[test]
fn acts_move_chapter_groups_and_leave_unassigned_first() {
    let v = novel();
    for name in ["Departure", "Return"] {
        json(&v, &["move", "--new-act", name], 0);
    }
    json(&v, &["move", "1", "a1"], 0);
    json(&v, &["move", "1", "a2"], 0);
    json(&v, &["move", "a2", "a1"], 0);
    let outline = json(&v, &["move"], 0);
    let groups = &outline["children"];
    assert_eq!(groups[0]["children"][0]["label"], "10");
    assert_eq!(groups[1]["label"], "Return");
    assert_eq!(groups[1]["children"][0]["label"], "2");
    assert_eq!(groups[2]["children"][0]["label"], "Opening");
}

#[test]
fn move_updates_confirmed_links_without_removing_manual_properties() {
    let v = novel();
    let dir = v.0.join("StoryBible/Characters");
    fs::create_dir_all(&dir).unwrap();
    fs::write(
        dir.join("ada.md"),
        "---\ntype: person\ntitle: Ada\naliases: [Countess]\n---\n",
    )
    .unwrap();
    let places = v.0.join("StoryBible/Places");
    fs::create_dir_all(&places).unwrap();
    fs::write(
        places.join("port.md"),
        "---\ntype: place\ntitle: Port\n---\n",
    )
    .unwrap();
    let path = v.0.join("Chapters/2.md");
    fs::write(
        &path,
        "---\ncharacters: [\"[[Bob]]\"]\nplaces:\n  - Hill\ncustom: keep\n---\nNight.",
    )
    .unwrap();
    fs::write(
        v.0.join("Chapters/open.md"),
        "---\nposition: 1\n---\n<!-- scene: Location: [[Port]] -->\n\n[[Countess]] saw [[Ada]].",
    )
    .unwrap();
    json(&v, &["move", "1.1", "2"], 0);
    let updated = fs::read_to_string(path).unwrap();
    assert!(
        updated.contains("characters: [\"[[Ada]]\", \"[[Bob]]\"]"),
        "{updated}"
    );
    assert!(
        updated.contains("places:\n  - \"[[Port]]\"\n  - Hill\ncustom: keep"),
        "{updated}"
    );
}
