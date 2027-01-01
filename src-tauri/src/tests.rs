use super::*;

#[test]
fn counts_only_manuscript_bodies() -> std::io::Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    for name in ["Chapters", "Scenes", "StoryBible"] {
        fs::create_dir(root.join(name))?;
    }
    let chapter = "---\ntitle: Hidden words\n---\n";
    fs::write(root.join("Chapters/a.md"), chapter)?;
    fs::write(
        root.join("Chapters/b.md"),
        format!("{chapter}Two **words**"),
    )?;
    fs::write(root.join("StoryBible/notes.md"), "Ignored")?;
    fs::write(root.join("Scenes/ignored.md"), "---\nunclosed")?;
    fs::write(root.join("Chapters/notes.txt"), "Ignored")?;
    fs::write(root.join("book.yaml"), "writing_goals: {wpm: 185}")?;
    let counts = read_vault(root).expect("valid vault");
    assert_eq!(counts.wpm, 185.0);
    assert_eq!(
        counts.files.iter().map(|f| f.words).collect::<Vec<_>>(),
        [0, 2]
    );
    assert_eq!(counts.files[0].body, "");
    assert_eq!(counts.files[1].body, "Two **words**");
    assert_eq!(fs::read_to_string(root.join("Chapters/a.md"))?, chapter);
    Ok(())
}

#[test]
fn distinguishes_empty_invalid_and_malformed_vaults() -> std::io::Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    assert!(read_vault(root).is_err());
    fs::create_dir(root.join("Chapters"))?;
    assert!(read_vault(root).expect("empty vault").files.is_empty());
    fs::write(root.join("Chapters/bad.md"), "---\nunclosed")?;
    assert!(read_vault(root)
        .err()
        .is_some_and(|e| e.contains("Chapters/bad.md")));
    Ok(())
}

#[test]
fn edits_preserve_yaml_and_refuse_stale_writes() -> Result<(), String> {
    let tmp = tempfile::tempdir().expect("temp vault");
    let dir = tmp.path().join("Chapters");
    fs::create_dir(&dir).expect("chapters");
    let path = dir.join("chapter.md");
    let prefix = "\u{feff}---\r\ntitle: Test # keep\r\nbeats: [one, two]\r\n...\r\n";
    fs::write(&path, format!("{prefix}Before")).expect("fixture");
    let mut vault = read_vault(tmp.path())?;
    let file = &mut vault.files[0];
    assert_eq!(file.save("New **words**\n")?, 2);
    assert_eq!(
        fs::read_to_string(&path).expect("saved"),
        format!("{prefix}New **words**\r\n")
    );
    assert_eq!(file.save("")?, 0);
    assert_eq!(fs::read_to_string(&path).expect("empty"), prefix);
    fs::write(&path, "External").expect("external edit");
    assert!(file.save("Conflict").is_err());
    assert_eq!(fs::read_to_string(&path).expect("unchanged"), "External");
    fs::remove_file(&path).expect("remove fixture");
    assert!(file.save("Missing").is_err());
    assert!(!path.exists());
    Ok(())
}

#[test]
fn external_refresh_updates_baseline_only_after_valid_read() -> Result<(), String> {
    let tmp = tempfile::tempdir().map_err(|e| e.to_string())?;
    let dir = tmp.path().join("Chapters");
    fs::create_dir(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("a.md");
    fs::write(&path, "Original").map_err(|e| e.to_string())?;
    let state = VaultState::default();
    select_vault(&state, Some(tmp.path()))?;
    assert!(refresh_selected(&state, 0)?.is_none());
    save_selected(&state, 0, "Saved here")?;
    assert!(refresh_selected(&state, 0)?.is_none());
    fs::write(&path, "---\nunclosed").map_err(|e| e.to_string())?;
    assert!(refresh_selected(&state, 0).is_err());
    assert!(save_selected(&state, 0, "Local").is_err());
    fs::write(&path, "---\ntitle: Outside\n---\nExternal edit").map_err(|e| e.to_string())?;
    let refreshed = refresh_selected(&state, 0)?.expect("external edit");
    assert_eq!(refreshed.body, "External edit");
    assert_eq!(refreshed.navigation.title.as_deref(), Some("Outside"));
    assert_eq!(save_selected(&state, 0, "After reload")?.words, 2);
    fs::remove_file(&path).map_err(|e| e.to_string())?;
    assert!(refresh_selected(&state, 0).is_err());
    Ok(())
}

#[test]
fn save_returns_the_exact_body_used_for_later_timeline_edits(
) -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    fs::create_dir(tmp.path().join("Chapters"))?;
    let path = tmp.path().join("Chapters/a.md");
    fs::write(&path, "---\r\ntitle: A\r\n---\r\nFirst")?;
    let state = VaultState::default();
    select_vault(&state, Some(tmp.path()))?;
    let saved = save_selected(&state, 0, "First\n\n***\n\nSecond")?;
    assert_eq!(saved.words, 2);
    assert_eq!(saved.body, "First\r\n\r\n***\r\n\r\nSecond");
    assert_eq!(saved.body, read_vault(tmp.path())?.files[0].body);
    Ok(())
}

#[test]
fn switching_vaults_and_saving_only_the_selected_file() -> Result<(), String> {
    let state = VaultState::default();
    assert!(save_selected(&state, 0, "no vault").is_err());
    let tmp = tempfile::tempdir().expect("temp vault");
    let dir = tmp.path().join("Chapters");
    fs::create_dir(&dir).expect("chapters");
    fs::write(dir.join("a.md"), "Original").expect("plain");
    fs::write(dir.join("b.md"), "---\nid: b\n---").expect("metadata");
    let vault = select_vault(&state, Some(tmp.path()))?.expect("opened");
    assert_eq!(vault.files[0].path, "Chapters/a.md");
    assert!(select_vault(&state, None)?.is_none());
    assert!(save_selected(&state, 2, "invalid").is_err());
    assert!(save_selected(&state, 0, "---\nid: unexpected\n---\nProse").is_err());
    assert_eq!(save_selected(&state, 1, "New prose")?.words, 2);
    assert_eq!(
        fs::read_to_string(dir.join("b.md")).expect("saved"),
        "---\nid: b\n---\nNew prose"
    );
    assert_eq!(
        fs::read_to_string(dir.join("a.md")).expect("other"),
        "Original"
    );
    Ok(())
}

#[cfg(unix)]
#[test]
fn rejects_linked_manuscript_directories() -> std::io::Result<()> {
    let tmp = tempfile::tempdir()?;
    std::os::unix::fs::symlink(tmp.path(), tmp.path().join("Chapters"))?;
    assert!(read_vault(tmp.path())
        .err()
        .is_some_and(|e| e.contains("linked")));
    Ok(())
}

#[test]
fn save_ipc_checks_selection_and_returns_body_count() {
    use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
    use tauri::Listener;
    let tmp = tempfile::tempdir().expect("vault");
    let dir = tmp.path().join("Chapters");
    fs::create_dir(&dir).expect("chapters");
    fs::write(dir.join("a.md"), "---\ntitle: Hidden\n---\nOld").expect("fixture");
    let picker = std::sync::Arc::new(Mutex::new(Some(rfd::FileHandle::from(
        tmp.path().to_owned(),
    ))));
    let selection = picker.clone();
    let app = analysis::tests::mock_download(configure(mock_builder()), tmp.path())
        .manage(LastVault(Some(tmp.path().join("settings"))))
        .manage(FolderPicker(Box::new(move |_| {
            Box::pin(std::future::ready(selection.lock().expect("picker").take()))
        })))
        .build(mock_context(noop_assets()))
        .expect("mock app");
    let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");
    let invoke = |cmd: &str, body| {
        get_ipc_response(
            &window,
            tauri::webview::InvokeRequest {
                cmd: cmd.into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: "tauri://localhost".parse().expect("local url"),
                body: tauri::ipc::InvokeBody::Json(body),
                headers: Default::default(),
                invoke_key: INVOKE_KEY.into(),
            },
        )
    };
    let save = || {
        invoke(
            "save_file",
            serde_json::json!({"index":0,"body":"New words"}),
        )
    };
    let open = || {
        invoke("open_vault", serde_json::json!({}))
            .expect("open")
            .deserialize::<serde_json::Value>()
            .expect("vault JSON")
    };
    assert!(invoke("editor_index", serde_json::json!({})).is_err());
    assert!(save().is_err());
    assert!(invoke("file_history", serde_json::json!({"index":0})).is_err());
    let refresh = || invoke("refresh_file", serde_json::json!({"index":0}));
    assert!(refresh().is_err());
    let restore = || {
        invoke("restore_vault", serde_json::json!({}))
            .expect("restore")
            .deserialize::<serde_json::Value>()
            .expect("snapshot")
    };
    assert!(restore().is_null());
    let snapshot = open();
    assert_eq!(restore(), snapshot);
    assert!(refresh()
        .expect("unchanged file")
        .deserialize::<serde_json::Value>()
        .expect("refresh JSON")
        .is_null());
    let (sender, receiver) = std::sync::mpsc::channel();
    let listener = app.listen("vault-changed", move |_| {
        let _ = sender.send(());
    });
    fs::write(dir.join("a.md"), "Outside").expect("external edit");
    receiver
        .recv_timeout(std::time::Duration::from_secs(8))
        .expect("watcher reports the external edit");
    assert!(invoke("file_changed", serde_json::json!({"index":0}))
        .expect("change status")
        .deserialize::<bool>()
        .expect("boolean"));
    fs::write(dir.join("a.md"), "---\ntitle: Hidden\n---\nOld").expect("restore fixture");
    app.unlisten(listener);
    let book = invoke("load_book", serde_json::json!({}))
        .expect("load missing book")
        .deserialize::<serde_json::Value>()
        .expect("book fields");
    assert_eq!(book["source"], serde_json::Value::Null);
    assert!(!tmp.path().join("book.yaml").exists());
    let request =
        serde_json::json!({"expected":null,"source":"title: Dawn\nwriting_goals: {wpm: 200}\n"});
    assert_eq!(
        invoke("save_book", request.clone())
            .expect("create book")
            .deserialize::<f64>()
            .expect("updated speed"),
        200.0
    );
    assert!(invoke("save_book", request).is_err());
    assert_eq!(read_vault(tmp.path()).expect("reopen").wpm, 200.0);
    let status = invoke("model_status", serde_json::json!({}))
        .expect("status")
        .deserialize::<serde_json::Value>()
        .expect("status fields");
    assert_eq!(status["installed"], false);
    assert_eq!(status["runtime"], false);
    assert!(invoke("install_model", serde_json::json!({})).is_err());
    fs::write(tmp.path().join("mock-runtime"), "test").expect("mock runtime");
    let failed = invoke("install_model", serde_json::json!({})).expect_err("corrupt download");
    assert!(failed.to_string().contains("verification"));
    assert!(!tmp.path().join("models/tokenizer.json").exists());
    assert!(invoke(
        "analyze_chapter",
        serde_json::json!({"index":9,"text":"Text"})
    )
    .is_err());
    let batch = invoke("analyze_paragraphs", serde_json::json!({
        "index":0, "paragraphs":["🌊 Éva Snow met 李. 🌙 Ada West", "", "Ada", "West", "Ada West"]
    })).expect("paragraph analysis").deserialize::<serde_json::Value>().expect("batch");
    let rows = &batch["paragraphs"];
    assert_eq!(
        rows[0][0],
        serde_json::json!({
            "text":"Éva Snow","name":"Éva Snow","kind":"unknown","known":false,
            "confidence":null,"start":3,"end":11
        })
    );
    assert_eq!(rows[0][1]["start"], 22);
    assert_eq!(rows[0][1]["end"], 30);
    for i in 1..4 {
        assert_eq!(rows[i], serde_json::json!([]));
    }
    assert_eq!(rows[4][0]["start"], 0);
    let analysis = invoke("analyze_chapter", serde_json::json!({"index":0,"text":""}))
        .expect("empty analysis")
        .deserialize::<serde_json::Value>()
        .expect("results");
    assert_eq!(analysis["findings"], serde_json::json!([]));

    assert!(invoke("file_history", serde_json::json!({"index":1})).is_err());
    assert_eq!(
        invoke("file_history", serde_json::json!({"index":0}))
            .expect("history")
            .deserialize::<serde_json::Value>()
            .expect("JSON"),
        serde_json::json!([])
    );
    assert!(invoke(
        "revision_body",
        serde_json::json!({"index":0,"revision":"abc"})
    )
    .is_err());
    assert_eq!(
        snapshot["files"][0],
        serde_json::json!({"frontmatter":"title: Hidden\n","path":"Chapters/a.md","words":1,"body":"Old","navigation":{"title":"Hidden","id":null,"position":null}})
    );
    let preview = |initialize: bool| {
        invoke(
            "preview_revision",
            serde_json::json!({"initialize":initialize}),
        )
        .expect("preview")
        .deserialize::<serde_json::Value>()
        .expect("revision preview")
    };
    let revision_status = || {
        invoke("revision_status", serde_json::json!({}))
            .expect("read pending changes")
            .deserialize::<serde_json::Value>()
            .expect("revision status")
    };
    let timeline = |tagged: bool| {
        invoke(
            "revision_timeline",
            serde_json::json!({"after":null,"path":null,"tagged":tagged}),
        )
        .expect("read timeline")
        .deserialize::<serde_json::Value>()
        .expect("timeline JSON")
    };
    assert!(revision_status().is_null());
    assert_eq!(timeline(false), serde_json::json!([]));
    assert!(preview(false).is_null());
    assert!(!tmp.path().join(".git").exists());
    let initial = preview(true);
    assert_eq!(revision_status(), initial["files"]);
    let files = initial["files"].as_array().expect("revision files");
    assert!(files.iter().any(|f| f["path"] == ".threadmark/config.json"));
    assert!(!files
        .iter()
        .any(|f| f["path"] == ".threadmark/index.sqlite"));
    assert!(files.iter().any(|f| f["path"] == "Chapters/a.md"));
    invoke(
        "save_revision",
        serde_json::json!({"token":initial["token"],"message":"First draft"}),
    )
    .expect("revision");
    assert_eq!(preview(false)["files"], serde_json::json!([]));
    let history = invoke("file_history", serde_json::json!({"index":0}))
        .expect("revisions")
        .deserialize::<serde_json::Value>()
        .expect("history");
    assert_eq!(history[0]["summary"], "First draft");
    assert_eq!(revision_status(), serde_json::json!([]));
    assert_eq!(timeline(false)[0]["id"], history[0]["id"]);
    invoke(
        "mark_milestone",
        serde_json::json!({"revision":history[0]["id"],"name":"Beta Copy"}),
    )
    .expect("mark milestone");
    assert_eq!(timeline(true)[0]["tags"], serde_json::json!(["Beta Copy"]));
    let patch = invoke(
        "revision_patch",
        serde_json::json!({"revision":history[0]["id"],"path":"Chapters/a.md"}),
    )
    .expect("read comparison")
    .deserialize::<String>()
    .expect("patch");
    assert!(patch.contains("+Old"));
    let update = |yaml: &str| {
        invoke(
            "save_properties",
            serde_json::json!({"index":0,"body":null,"frontmatter":yaml}),
        )
    };
    assert!(update("writing_goals: {words: -1}").is_err());
    assert!(update("title: Bad\n---\nInjected").is_err());
    let saved = update("title: Revised\nposition: 2")
        .expect("properties")
        .deserialize::<serde_json::Value>()
        .expect("file");
    assert_eq!(saved["navigation"]["title"], "Revised");
    assert_eq!(saved["navigation"]["position"], 2);
    assert_eq!(saved["body"], "Old");
    assert_eq!(saved["words"], 1);
    assert!(open().is_null(), "cancel keeps the selected vault");
    assert_eq!(
        save()
            .expect("save")
            .deserialize::<serde_json::Value>()
            .expect("saved prose"),
        serde_json::json!({"words":2,"body":"New words"})
    );
    assert_eq!(
        fs::read_to_string(dir.join("a.md")).expect("reread"),
        "---\ntitle: Revised\nposition: 2\n---\nNew words"
    );
    let status = || {
        invoke("get_db_status", serde_json::json!({}))
            .expect("status")
            .deserialize::<serde_json::Value>()
            .expect("db status")
    };
    let (events, phases) = std::sync::mpsc::channel();
    app.listen("db-status-changed", move |event| {
        let state: serde_json::Value = serde_json::from_str(event.payload()).expect("event");
        let _ = events.send(state["phase"].clone());
    });
    let links = || {
        invoke("editor_index", serde_json::json!({}))
            .expect("index selected vault")
            .deserialize::<serde_json::Value>()
            .expect("editor index JSON")
    };
    assert_eq!(links()["entities"], serde_json::json!([]));
    assert_eq!(phases.try_recv().expect("start"), "indexing");
    assert_eq!(phases.try_recv().expect("end"), "ready");
    assert_eq!(status()["chapters"], 1);
    assert!(status()["bytes"].as_u64().is_some_and(|n| n > 0));
    invoke(
        "save_file",
        serde_json::json!({"index":0,"body":"Hello [[Ada]]"}),
    )
    .expect("save link");
    let indexed = links();
    assert_eq!(indexed["entities"][0]["name"], "Ada");
    assert_eq!(indexed["entities"][0]["links"][0]["path"], "Chapters/a.md");
    assert_eq!(indexed["entities"][0]["links"][0]["line"], 5);
    save().expect("remove link");
    assert_eq!(links()["entities"], serde_json::json!([]));

    // Opt in to timing the real save command through the mock IPC transport.
    if std::env::var_os("PROFILE_EDITOR").is_some() {
        let sentence = "Beyond the *silent* valley [[Marin]] watched the **silver** river flowing beneath the ancient bridge. ";
        for words in [3000, 15000, 30000] {
            let chapter = (0..words / 75)
                .map(|i| {
                    let prefix = match i % 10 {
                        0 => "---\n\n## ",
                        5 => "> ",
                        _ => "",
                    };
                    format!("{prefix}{}", sentence.repeat(5).trim())
                })
                .collect::<Vec<_>>()
                .join("\n\n");
            let mut times = Vec::new();
            for i in 0..20 {
                let body = chapter.replacen("Marin", &format!("Marin{i}"), 1);
                let start = std::time::Instant::now();
                invoke("save_file", serde_json::json!({"index":0,"body":body}))
                    .expect("benchmark save");
                times.push(start.elapsed());
            }
            times.sort();
            println!("{words} words, mock IPC + disk p95: {:?}", times[18]);
        }
    }

    let chapter = invoke(
        "manage_manuscript",
        serde_json::json!({"change":{"action":"append","positions":[]}}),
    )
    .expect("create chapter")
    .deserialize::<serde_json::Value>()
    .expect("chapter JSON");
    assert_eq!(chapter["files"][1]["path"], "Chapters/chapter-003.md");
    let path = dir.join("chapter-003.md");
    assert!(path.is_file());
    fs::write(&path, "External revision").expect("external edit");
    let refreshed = invoke("refresh_file", serde_json::json!({"index":1}))
        .expect("refresh new chapter")
        .deserialize::<serde_json::Value>()
        .expect("refreshed chapter JSON");
    assert_eq!(refreshed["body"], "External revision");
    assert_eq!(refreshed["words"], 2);
    let bad = dir.join("invalid.md");
    fs::write(&bad, [0xff]).expect("invalid fixture");
    assert_eq!(links()["skipped"][0], "Chapters/invalid.md");
    assert_eq!(status()["phase"], "error");
    fs::remove_file(bad).expect("remove invalid fixture");
    invoke("rebuild_db_index", serde_json::json!({})).expect("rebuild");
    assert_eq!(status()["phase"], "ready");
    assert_eq!(status()["chapters"], 2);
    #[cfg(unix)]
    {
        let cache = tmp.path().join(".threadmark/index.sqlite");
        fs::remove_file(&cache).expect("remove fixture cache");
        std::os::unix::fs::symlink(&path, &cache).expect("linked cache");
        assert!(invoke("rebuild_db_index", serde_json::json!({})).is_err());
        assert_eq!(status()["phase"], "error");
        assert!(status()["error"]
            .as_str()
            .is_some_and(|s| s.contains("Linked cache path")));
    }
    assert!(status()["synced"].is_number());
    let second = tempfile::tempdir().expect("second vault");
    assert!(invoke("open_vault", serde_json::json!({"recent":second.path()})).is_err());
    *picker.lock().expect("picker") = Some(rfd::FileHandle::from(second.path().to_owned()));
    invoke("open_vault", serde_json::json!({"create":true})).expect("create second vault");
    assert!(second.path().join(".threadmark/config.json").is_file());
    assert_eq!(status()["phase"], "indexing");
    assert_eq!(status()["chapters"], 0);
    assert_eq!(links()["chapters"], 1);
    assert!(second.path().join(".threadmark/index.sqlite").is_file());
    let original = fs::read(dir.join("a.md")).expect("original chapter");
    invoke(
        "save_file",
        serde_json::json!({"index":0,"body":"Second manuscript"}),
    )
    .expect("save to second vault");
    assert_eq!(fs::read(dir.join("a.md")).expect("first vault"), original);
    assert!(
        fs::read_to_string(second.path().join("Chapters/chapter-001.md"))
            .expect("saved")
            .ends_with("Second manuscript")
    );
    assert_eq!(
        fs::read_to_string(path).expect("unchanged"),
        "External revision"
    );
    let registry = invoke(
        "vault_registry",
        serde_json::json!({"request":{"action":"list"}}),
    )
    .expect("registry")
    .deserialize::<serde_json::Value>()
    .expect("recent vaults");
    let recent = registry["recent"].as_array().expect("entries");
    assert_eq!(recent.len(), 2);
    invoke("close_vault", serde_json::json!({})).expect("close");
    assert!(invoke(
        "manage_manuscript",
        serde_json::json!({"change":{"action":"append","positions":[]}})
    )
    .is_err());
    let previous = invoke(
        "open_vault",
        serde_json::json!({"recent":recent[1]["path"]}),
    )
    .expect("switch back")
    .deserialize::<serde_json::Value>()
    .expect("previous vault");
    assert_eq!(previous["files"][1]["body"], "External revision");
    let parent = tempfile::tempdir().expect("quick start location");
    *picker.lock().expect("picker") = Some(rfd::FileHandle::from(parent.path().to_owned()));
    invoke("quick_start_folder", serde_json::json!({"choose":true})).expect("choose");
    for name in ["Untitled Project", "Untitled Project 2"] {
        let project = invoke("quick_start", serde_json::json!({}))
            .expect("quick start")
            .deserialize::<serde_json::Value>()
            .expect("snapshot");
        assert_eq!(project["resume_index"], 0);
        assert_eq!(project["name"], name);
        assert!(parent
            .path()
            .join(name)
            .join("Chapters/chapter-001.md")
            .is_file());
    }
}

#[test]
fn refuses_readonly_files() -> std::io::Result<()> {
    let tmp = tempfile::tempdir()?;
    let dir = tmp.path().join("Chapters");
    fs::create_dir(&dir)?;
    let path = dir.join("protected.md");
    fs::write(&path, "Original")?;
    let mut vault = read_vault(tmp.path()).expect("readable vault");
    let original = fs::metadata(&path)?.permissions();
    let mut readonly = original.clone();
    readonly.set_readonly(true);
    fs::set_permissions(&path, readonly)?;
    let result = vault.files[0].save("Replace");
    fs::set_permissions(&path, original)?;
    assert_eq!(result, Err("File is read-only".into()));
    assert_eq!(fs::read_to_string(path)?, "Original");
    Ok(())
}

#[test]
fn explorer_uses_metadata_and_reads_existing_story_sheets() -> std::io::Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    for dir in ["Chapters", "StoryBible/Characters", "StoryBible/Places"] {
        fs::create_dir_all(root.join(dir))?;
    }
    fs::write(
        root.join("Chapters/c.md"),
        "---\nid: c\ntitle: Arrival\nposition: 2\n---",
    )?;
    fs::write(
        root.join("StoryBible/Characters/ada.md"),
        "---\ntitle: Ada\n---\nOne person",
    )?;
    fs::write(root.join("StoryBible/Places/port.md"), "A port")?;
    let vault = read_vault(root).expect("valid");
    assert_eq!(vault.files.len(), 3);
    let [chapter, person, place] = vault.files.as_slice() else {
        panic!("missing files")
    };
    assert_eq!(chapter.navigation.title.as_deref(), Some("Arrival"));
    assert_eq!(chapter.navigation.id.as_deref(), Some("c"));
    assert_eq!(chapter.navigation.position, Some(2));
    assert_eq!(person.words, 2);
    assert_eq!(place.body, "A port");
    assert!(place.navigation.title.is_none());
    Ok(())
}

#[test]
fn review_reads_committed_bodies_without_touching_the_worktree(
) -> Result<(), Box<dyn std::error::Error>> {
    use std::process::Command;
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    let path = Path::new("Chapters/test.md");
    fs::create_dir(root.join("Chapters"))?;
    assert!(review_history(root, path)?.is_empty());
    assert!(!root.join(".git").exists());
    let git = threadmark_core::git_store::GitStore::open(root)?;
    assert!(review_history(root, path)?.is_empty());
    for (key, value) in [
        ("user.name", "Writer"),
        ("user.email", "writer@example.org"),
    ] {
        assert!(Command::new("git")
            .current_dir(root)
            .args(["config", "--local", key, value])
            .status()?
            .success());
    }
    fs::write(root.join(path), "---\ntitle: Hidden\n---\nOld")?;
    let first = git.snapshot("First")?;
    fs::write(root.join(path), "New")?;
    git.snapshot("Second")?;
    fs::write(root.join(path), "Working copy")?;
    let history = review_history(root, path)?;
    assert_eq!(history.len(), 2);
    assert_eq!(history[0].summary, "Second");
    assert_eq!(history[1].id, first.to_string());
    assert_eq!(review_body(root, path, &history[1].id)?, "Old");
    assert!(review_body(root, path, "invalid").is_err());
    assert_eq!(fs::read_to_string(root.join(path))?, "Working copy");
    Ok(())
}

#[test]
fn inline_scenes_share_one_chapter_and_preserve_metadata() -> Result<(), Box<dyn std::error::Error>>
{
    let tmp = tempfile::tempdir()?;
    threadmark_core::Vault::init_with_example_chapter(tmp.path())?;
    let mut vault = read_vault(tmp.path())?;
    assert_eq!(vault.files.len(), 1);
    let chapter = &mut vault.files[0];
    assert_eq!(chapter.path, "Chapters/chapter-001.md");
    let header = chapter
        .original
        .strip_suffix(&chapter.body)
        .expect("header")
        .to_owned();
    assert!(!header.contains("\nbeats:"));
    assert!(chapter.body.contains("label: Establish the setting"));
    assert!(chapter.body.contains("label: The missed calls"));
    let metadata = threadmark_core::parser::parse_chapter_frontmatter(&chapter.original)?
        .expect("chapter metadata");
    let goals = metadata.writing_goals.expect("example chapter goals");
    assert_eq!(goals.words, Some(3000));
    assert_eq!(goals.reading_time_seconds, Some(900));
    assert!(!chapter.body.contains("writing_goals:"));
    assert!(!chapter.body.contains("beats:"));
    let body = "One scene.\n\n---\n\nAnother **scene**.\n\n---\n\nEnd.";
    assert_eq!(chapter.save(body)?, 5);
    let reopened = read_vault(tmp.path())?;
    assert_eq!(reopened.files.len(), 1);
    assert_eq!(reopened.files[0].original, format!("{header}{body}"));
    assert_eq!(reopened.files[0].body, body);
    assert_eq!(reopened.files[0].words, 5);
    assert!(!tmp.path().join("Scenes").exists());
    Ok(())
}

#[test]
fn properties_and_prose_save_atomically() -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    fs::create_dir(tmp.path().join("Chapters"))?;
    let path = tmp.path().join("Chapters/test.md");
    fs::write(&path, "\u{feff}First\r\n\r\n---\r\n\r\nSecond")?;
    let mut vault = read_vault(tmp.path())?;
    let file = &mut vault.files[0];
    assert!(file.frontmatter.is_empty());
    let yaml = "title: New # note\nwriting_goals:\n  words: 2400\ncustom: yes\n";
    let body = "New **first**\n\n---\n\nSecond";
    assert_eq!(file.write_document(body, Some(yaml))?, 3);
    let disk = fs::read_to_string(&path)?;
    assert_eq!(
        disk,
        format!(
            "\u{feff}---\r\n{}---\r\n{}",
            yaml.replace('\n', "\r\n"),
            body.replace('\n', "\r\n")
        )
    );
    let reopened = read_vault(tmp.path())?;
    assert_eq!(reopened.files[0].frontmatter, yaml);
    assert!(file
        .write_document("Changed", Some("beats: invalid"))
        .is_err());
    assert_eq!(fs::read_to_string(&path)?, disk);
    fs::write(&path, "External")?;
    assert!(file.write_document("Changed", Some(yaml)).is_err());
    assert_eq!(fs::read_to_string(path)?, "External");
    Ok(())
}

#[test]
fn creates_unique_editable_chapters() -> Result<(), String> {
    let root = tempfile::tempdir().expect("temp vault");
    let dir = root.path().join("Chapters");
    fs::create_dir(&dir).expect("chapters");
    fs::write(
        dir.join("chapter-002.md"),
        "---\nid: chapter-003\nposition: 1\n---\nKeep",
    )
    .expect("existing");
    let mut vault = read_vault(root.path())?;
    let chapter = append_chapter(&mut vault)?;
    assert_eq!(chapter.path, "Chapters/chapter-004.md");
    assert_eq!(chapter.navigation.position, Some(4));
    let id = chapter.navigation.id.clone().ok_or("missing chapter ID")?;
    uuid::Uuid::parse_str(&id).map_err(|err| err.to_string())?;
    assert!(chapter.frontmatter.contains("status: draft\n"));
    vault.files[1].save("Opening")?;
    assert_eq!(append_chapter(&mut vault)?.navigation.position, Some(5));
    let reopened = read_vault(root.path())?;
    assert_eq!(reopened.files[0].body, "Keep");
    assert_eq!(reopened.files[1].body, "Opening");
    assert_eq!(reopened.files[1].navigation.id.as_ref(), Some(&id));
    Ok(())
}

#[test]
fn restores_fresh_files_and_handles_missing_vaults() -> std::io::Result<()> {
    let tmp = tempfile::tempdir()?;
    let last = LastVault(Some(tmp.path().join("settings")));
    let root = tmp.path().join("novel");
    fs::create_dir_all(root.join("Chapters"))?;
    last.remember(&mut read_vault(&root).expect("vault"), None)?;
    fs::write(root.join("Chapters/a.md"), "New text")?;
    let snapshot = last.restore().expect("restore").expect("vault");
    assert_eq!(snapshot.files[0].body, "New text");
    assert_eq!(snapshot.root, root.canonicalize()?);
    fs::rename(&root, tmp.path().join("moved"))?;
    assert!(last.restore().is_err());
    Ok(())
}

#[test]
fn new_vault_starts_with_a_chapter_and_resumes_latest_edit() -> std::io::Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    let vault = create_vault(root).expect("create");
    assert_eq!(vault.resume_index, Some(0));
    assert_eq!(vault.files.len(), 1);
    assert!(create_vault(root).is_err());
    let other = root.join("StoryBible/Places/Harbor.md");
    fs::write(&other, "Harbor")?;
    let old = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1000000000);
    fs::File::options()
        .write(true)
        .open(&other)?
        .set_modified(old)?;
    let last = LastVault(Some(root.join("settings")));
    last.remember(&mut read_vault(root).expect("vault"), None)?;
    let restored = last.restore().expect("restore").expect("snapshot");
    assert_eq!(restored.resume_index, Some(0));
    fs::remove_file(&vault.files[0].disk_path)?;
    fs::remove_file(other)?;
    assert_eq!(read_vault(root).expect("empty").resume_index, None);
    Ok(())
}

#[test]
fn proofing_commands_respect_vault_and_session_scope() -> Result<(), Box<dyn std::error::Error>> {
    use serde_json::{json, Value};
    use tauri::test::{mock_builder, mock_context, noop_assets};
    let tmp = tempfile::tempdir()?;
    let app = configure(mock_builder()).build(mock_context(noop_assets()))?;
    let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build()?;
    let invoke = |cmd: &str, body| test_command(&window, cmd, body);
    let word = "Zzqvornix";
    let text = "😀 Zzqvornix walked home.";
    let add = || invoke("add_to_dictionary", json!({"word":word}));
    let lint = || {
        invoke(
            "lint_document",
            json!({"text":text,"dialect":"US","names":[]}),
        )
    };
    let spelling = |rows: &Value| {
        rows.as_array()
            .and_then(|items| {
                items
                    .iter()
                    .find(|d| d["category"] == "Spelling" && d["start"] == 3)
            })
            .map(|d| d["rule"].clone())
    };
    assert!(add().is_err());
    let state = app.state::<VaultState>();
    *state.lock().expect("vault") = Some(create_vault(tmp.path())?);
    let rule = spelling(&lint()?).ok_or("missing spelling diagnostic")?;
    let blocks = invoke(
        "lint_range",
        json!({"blocks":[text,"Hello world."],"dialect":"US","names":[word]}),
    )?;
    assert_eq!(blocks.as_array().map(Vec::len), Some(2));
    assert!(spelling(&blocks[0]).is_none());
    assert!(invoke("add_to_dictionary", json!({"word":"two words"})).is_err());
    add()?;
    add()?;
    assert_eq!(
        fs::read_to_string(tmp.path().join(".threadmark/dictionary.txt"))?,
        format!("{word}\n")
    );
    *state.lock().expect("vault") = Some(read_vault(tmp.path())?);
    assert!(spelling(&lint()?).is_none());
    *state.lock().expect("vault") = None;
    assert!(spelling(&lint()?).is_some());
    invoke("ignore_lint", json!({"rule":rule}))?;
    assert!(spelling(&lint()?).is_none());
    for dialect in ["UK", "AU", "CA", "IN"] {
        let result = invoke(
            "lint_range",
            json!({"blocks":[text],"dialect":dialect,"names":[]}),
        )?;
        assert!(spelling(&result[0]).is_none(), "ignored rule in {dialect}");
    }
    Ok(())
}

#[test]
fn watcher_filters_paths_before_dispatch() -> std::io::Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    assert!(watched_path(root, &root.join("Chapters/moved.MD")));
    assert!(watched_path(root, &root.join("StoryBible/Places")));
    assert!(!watched_path(root, &root.join("../outside.md")));
    assert!(!watched_path(root, &root.join(".git/hidden.md")));
    assert!(!watched_path(root, &root.with_extension("md")));
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(root, root.join("link"))?;
        assert!(!watched_path(root, &root.join("link/nested.md")));
    }
    Ok(())
}

#[test]
fn missing_chapter_can_be_restored_retried_and_reopened() -> Result<(), Box<dyn std::error::Error>>
{
    let tmp = tempfile::tempdir()?;
    let dir = tmp.path().join("Chapters");
    fs::create_dir(&dir)?;
    let path = dir.join("arrival.md");
    let header = "---\ntitle: Arrival\ncustom: preserved\n---\n";
    let original = format!("{header}Original");
    fs::write(&path, &original)?;
    let state = VaultState::default();
    select_vault(&state, Some(tmp.path()))?;

    let prose = "Zoë met [[Ada]].\n\n---\n\n**Home** at last.";
    fs::remove_file(&path)?;
    assert!(save_selected(&state, 0, prose).is_err());
    assert!(!path.exists());

    fs::write(&path, "Different draft")?;
    assert!(save_selected(&state, 0, prose).is_err());
    assert_eq!(fs::read_to_string(&path)?, "Different draft");

    fs::write(&path, original)?;
    save_selected(&state, 0, prose)?;
    assert_eq!(fs::read_to_string(&path)?, format!("{header}{prose}"));
    let reopened = read_vault(tmp.path())?;
    assert_eq!(reopened.files[0].body, prose);
    Ok(())
}

fn test_command(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    cmd: &str,
    body: serde_json::Value,
) -> Result<serde_json::Value, String> {
    use tauri::test::{get_ipc_response, INVOKE_KEY};
    get_ipc_response(
        window,
        tauri::webview::InvokeRequest {
            cmd: cmd.into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().expect("local url"),
            body: tauri::ipc::InvokeBody::Json(body),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.into(),
        },
    )
    .map_err(|e| e.to_string())?
    .deserialize::<serde_json::Value>()
    .map_err(|e| e.to_string())
}

#[test]
fn offline_story_bible_round_trip() -> Result<(), Box<dyn std::error::Error>> {
    use serde_json::json;
    use tauri::test::{mock_builder, mock_context, noop_assets};
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    let app = analysis::tests::mock_download(configure(mock_builder()), root)
        .build(mock_context(noop_assets()))?;
    let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build()?;
    let call = |cmd: &str, body| test_command(&window, cmd, body);
    *app.state::<VaultState>().lock().expect("state") = Some(create_vault(root)?);
    let chapter = root.join("Chapters/chapter-001.md");
    let original = fs::read(&chapter)?;
    let mut settings = call("ner_settings", json!({}))?["managed"].clone();
    settings["backend"] = json!("dictionary");
    call("save_ner_settings", json!({"settings":settings}))?;
    let scan = |text: &str| call("analyze_paragraphs", json!({"index":0,"paragraphs":[text]}));
    assert_eq!(scan("Éva Stone")?["paragraphs"][0][0]["known"], false);
    call(
        "create_sheet",
        json!({"name":"Éva Stone","aliases":["Éva"],"kind":"person"}),
    )?;
    call(
        "create_sheet",
        json!({"name":"North Port","aliases":["Port"],"kind":"place"}),
    )?;
    let template = call("sheet_template", json!({"kind":"object"}))?;
    assert!(template["custom_body"].is_null());
    assert!(template["default_body"]
        .as_str()
        .ok_or("template")?
        .contains("Origin"));
    let custom = "# {{name}}\n\n## Last seen\n";
    call(
        "save_sheet_template",
        json!({"kind":"object","body":custom,"expected":null}),
    )?;
    let item = call(
        "create_sheet",
        json!({"kind":"object","name":"Compass","aliases":["Needle"]}),
    )?;
    assert_eq!(item["body"], "# Compass\n\n## Last seen\n");
    let path = root.join("StoryBible/Items/Compass.md");
    let before = fs::read_to_string(&path)?;
    assert!(before.contains("type: object"));
    assert!(before.contains("Needle"));
    call(
        "save_sheet_template",
        json!({"kind":"object","body":"","expected":custom}),
    )?;
    let blank = call(
        "create_sheet",
        json!({"kind":"object","name":"Watch","aliases":[]}),
    )?;
    assert_eq!(blank["body"], "");
    assert_eq!(fs::read_to_string(&path)?, before);
    let prose = "🌙 Éva Stone met Éva, in North Port.";
    let result = scan(prose)?;
    assert_eq!(result["gliner"], false);
    assert!(result["warning"].is_null());
    let hits = result["paragraphs"][0]
        .as_array()
        .ok_or("missing mentions")?;
    assert_eq!(hits.len(), 3);
    assert_eq!(hits[0]["start"], 3);
    assert_eq!(hits[0]["text"], "Éva Stone");
    assert_eq!(hits[1]["name"], "Éva Stone");
    assert_eq!(hits[2]["kind"], "place");
    assert_eq!(fs::read(&chapter)?, original);

    let body = "🌙 [[Éva Stone|Éva]] in North Port.\n\n---\n\nÉva, again.";
    call("save_file", json!({"index":0,"body":body}))?;
    let saved = fs::read(&chapter)?;
    let index = call("editor_index", json!({}))?;
    let person = index["entities"]
        .as_array()
        .ok_or("entities")?
        .iter()
        .find(|e| e["name"] == "Éva Stone")
        .ok_or("missing character")?;
    assert_eq!(person["links"].as_array().ok_or("links")?.len(), 1);
    let appearances = person["appearances"].as_array().ok_or("appearances")?;
    assert_eq!(appearances.len(), 2);
    assert_eq!(appearances[0]["linked"], true);
    assert_eq!(appearances[1]["scene"], 2);
    assert_eq!(appearances[1]["linked"], false);
    assert_eq!(call("rebuild_db_index", json!({}))?, index);
    assert_eq!(fs::read(&chapter)?, saved);
    if std::env::var_os("PROFILE_EDITOR").is_some() {
        for words in [3000, 15000, 30000] {
            let sentence = "Éva watched the boats leave North Port while the tide carried lanterns across the bay ";
            let prefix = sentence
                .repeat(5)
                .split_whitespace()
                .take(74)
                .collect::<Vec<_>>()
                .join(" ");
            let paragraphs: Vec<_> = (0..words / 75).map(|i| format!("{prefix} {i}")).collect();
            let start = std::time::Instant::now();
            let batch = call(
                "analyze_paragraphs",
                json!({"index":0,"paragraphs":paragraphs}),
            )?;
            let elapsed = start.elapsed();
            let rows = batch["paragraphs"].as_array().ok_or("missing batch")?;
            assert_eq!(rows.len(), paragraphs.len());
            assert!(rows
                .iter()
                .all(|row| row.as_array().is_some_and(|hits| hits.len() == 10)));
            let mut edits = Vec::new();
            for i in 0..20 {
                let start = std::time::Instant::now();
                scan(&format!("{} {i}", paragraphs[0]))?;
                edits.push(start.elapsed());
            }
            edits.sort();
            println!(
                "{words} words, dictionary batch {elapsed:?}, one paragraph p95 {:?}",
                edits[18]
            );
        }
    }
    Ok(())
}

#[test]
fn search_ipc_filters_saved_and_live_chapters() -> Result<(), Box<dyn std::error::Error>> {
    use serde_json::json;
    use tauri::test::{mock_builder, mock_context, noop_assets};
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    let app = analysis::tests::mock_download(configure(mock_builder()), root)
        .build(mock_context(noop_assets()))?;
    let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build()?;
    let path = "Chapters/chapter-001.md";
    *app.state::<VaultState>().lock().expect("state") = Some(create_vault(root)?);
    fs::write(
        root.join(path),
        "---\ntags: [Car]\n---\nThe **door** slammed.",
    )?;
    fs::write(root.join("Chapters/other.md"), "The door slammed.")?;
    test_command(&window, "editor_index", json!({}))?;
    let search = |drafts| {
        test_command(
            &window,
            "search_vault",
            json!({"request":{
                "query":"tag: Car AND “door slammed”","scope":"","case_sensitive":false,
                "whole_word":true,"fuzzy":false,"drafts":drafts
            }}),
        )
    };
    let error = test_command(
        &window,
        "search_vault",
        json!({"request":{
            "query":"🚪 AND tag:","scope":"","case_sensitive":false,
            "whole_word":false,"fuzzy":false,"drafts":[]
        }}),
    )
    .expect_err("missing field value");
    let diagnostic: serde_json::Value = serde_json::from_str(&error)?;
    assert_eq!(diagnostic["offset"], 11);
    assert!(diagnostic["message"]
        .as_str()
        .unwrap_or_default()
        .contains("value"));
    let rows = search(json!([]))?;
    assert_eq!(
        rows,
        json!([{"path":path,"passages":[{"ordinal":0,"text":"The door slammed.","ranges":[[4,16]],"approximate":[]}]}])
    );
    assert_eq!(
        search(json!([{"path":path,"body":"Quiet","frontmatter":"tags: [Car]"}]))?,
        json!([])
    );
    assert_eq!(search(json!([]))?, rows);
    Ok(())
}

#[test]
fn named_creation_requires_a_new_child_folder() -> std::io::Result<()> {
    let tmp = tempfile::tempdir()?;
    for bad in ["", ".", "..", "a/b", "a\\b", "C:bad"] {
        assert!(create_named_vault(tmp.path(), bad, false).is_err());
    }
    let result = create_named_vault(tmp.path(), " My Story ", false).expect("new vault");
    assert_eq!(result.name, "My Story");
    assert_eq!(result.resume_index, Some(0));
    assert!(create_named_vault(tmp.path(), "My Story", false).is_err());
    Ok(())
}

#[test]
fn manuscript_commands_restore_chapters_and_scenes() -> Result<(), Box<dyn std::error::Error>> {
    use serde_json::json;
    use tauri::test::{mock_builder, mock_context, noop_assets};
    let tmp = tempfile::tempdir()?;
    let app = analysis::tests::mock_download(configure(mock_builder()), tmp.path())
        .build(mock_context(noop_assets()))?;
    let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build()?;
    let change = |action| test_command(&window, "manage_manuscript", json!({"change":action}));
    let trash = || test_command(&window, "manuscript_trash", json!({}));
    assert!(trash().is_err());
    let vault = create_vault(tmp.path())?;
    let shifted = vault.files[0]
        .frontmatter
        .replace("position: 1", "position: 2");
    *app.state::<VaultState>().lock().expect("state") = Some(vault);
    let fragment = "<!-- scene: Title: Arrival -->\n\nSecond";
    let body = format!("First\n\n***\n\n{fragment}");
    let inserted = change(json!({
        "action":"insert", "frontmatter":"id: intro\ntitle: Intro\nposition: 1\n", "body":body,
        "positions":[{"index":0,"frontmatter":shifted}]
    }))?;
    assert_eq!(inserted["files"][0]["navigation"]["position"], 2);
    let path = inserted["files"][1]["path"]
        .as_str()
        .ok_or("missing chapter")?;
    let reduced = change(json!({
        "action":"delete_scene","index":1,"scene":1,"title":"Arrival",
        "fragment":fragment,"remaining":"First"
    }))?;
    assert_eq!(reduced["files"][1]["body"], "First");
    let scene = trash()?[0].clone();
    assert_eq!(scene["fragment"], fragment);
    assert_eq!(scene["path"], path);
    assert_eq!(scene["scene"], 1);
    let restored = change(json!({"action":"restore","id":scene["id"],"body":null}))?;
    assert_eq!(restored["files"][1]["body"], body);
    let deleted = change(json!({"action":"delete_chapter","index":1}))?;
    assert_eq!(deleted["files"].as_array().ok_or("files")?.len(), 1);
    assert!(!tmp.path().join(path).exists());
    let chapter = trash()?[0].clone();
    assert!(chapter["scene"].is_null());
    assert_eq!(chapter["chapter_id"], "intro");
    change(json!({"action":"restore","id":chapter["id"],"body":null}))?;
    assert!(fs::read_to_string(tmp.path().join(path))?.ends_with(&body));
    assert_eq!(trash()?, json!([]));
    Ok(())
}

#[test]
fn example_opens_first_chapter_with_fresh_identity() -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    let mut first = create_named_vault(tmp.path(), "Janus", true)?;
    assert_eq!(
        first.files[first.resume_index.expect("first chapter")].path,
        "Chapters/01.md"
    );
    assert_eq!(first.files.len(), 27);
    assert!(first.root.join("book.yaml").is_file());
    assert!(first.root.join("Acts.md").is_file());
    assert_eq!(fs::read_dir(first.root.join("Plot Threads"))?.count(), 5);
    assert!(!first.root.join(".threadmark/config.json").exists());
    vaults::prepare(&mut first)?;
    let mut second = create_named_vault(tmp.path(), "Janus 2", true)?;
    vaults::prepare(&mut second)?;
    let id = |vault: &VaultSnapshot| -> Result<serde_json::Value, Box<dyn std::error::Error>> {
        let config: serde_json::Value =
            serde_json::from_slice(&fs::read(vault.root.join(".threadmark/config.json"))?)?;
        Ok(config["id"].clone())
    };
    assert_ne!(id(&first)?, id(&second)?);
    assert!(create_named_vault(tmp.path(), "Janus", true).is_err());
    Ok(())
}

#[test]
fn organizer_refreshes_both_chapters_and_rejects_stale_moves(
) -> Result<(), Box<dyn std::error::Error>> {
    use serde_json::json;
    use tauri::test::{mock_builder, mock_context, noop_assets};
    let tmp = tempfile::tempdir()?;
    let app = analysis::tests::mock_download(configure(mock_builder()), tmp.path())
        .build(mock_context(noop_assets()))?;
    let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build()?;
    let vault = create_vault(tmp.path())?;
    let from = &vault.files[0].disk_path;
    let original =
        "---\ntitle: First\nposition: 1\n---\nIntro\n\n<!-- beat: Escape -->\n\nRun away.";
    fs::write(from, original)?;
    let to = tmp.path().join("Chapters/second.md");
    fs::write(&to, "Late.")?;
    *app.state::<VaultState>().lock().expect("state") = Some(read_vault(tmp.path())?);
    let call = |revision: u64, request| {
        test_command(
            &window,
            "organize",
            json!({"revision":revision,"request":request}),
        )
    };
    let open = call(0, json!({"action":"open"}))?;
    assert_eq!(open["revision"], 1);
    let request = json!({"action":"move","source":"1.1.1","target":"2.1","after":false});
    let moved = call(1, request.clone())?;
    assert_eq!(moved["undo"], true);
    assert!(call(1, request).is_err());
    let files = moved["vault"]["files"].as_array().ok_or("missing files")?;
    assert!(files
        .iter()
        .any(|f| f["words"] == 1 && f["body"] == "Intro\n\n"));
    assert!(files
        .iter()
        .any(|f| f["words"] == 3 && f["body"] == "Late.\n\n<!-- beat: Escape -->\n\nRun away."));
    call(2, json!({"action":"undo"}))?;
    assert_eq!(fs::read_to_string(from)?, original);
    assert_eq!(fs::read_to_string(to)?, "Late.");
    call(
        3,
        json!({"action":"add","title":"Opening","description":"First act"}),
    )?;
    assert!(tmp.path().join("Acts.md").exists());
    call(4, json!({"action":"undo"}))?;
    assert!(!tmp.path().join("Acts.md").exists());
    Ok(())
}

#[test]
fn scoped_settings_and_history_commands() -> Result<(), Box<dyn std::error::Error>> {
    use serde_json::json;
    use tauri::test::{mock_builder, mock_context, noop_assets};
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    let app = analysis::tests::mock_download(configure(mock_builder()), root)
        .build(mock_context(noop_assets()))?;
    let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build()?;
    let call = |cmd: &str, body| test_command(&window, cmd, body);
    let vault = create_vault(root)?;
    let settings = |args| call("preferences", args);
    let edit = json!({"section":"proofreading","key":"language","value":"UK"});
    assert!(settings(json!({"scope":"vault","edit":edit})).is_err());
    assert!(settings(json!({"scope":"unknown","edit":edit})).is_err());
    let prefs = settings(
        json!({"scope":"application","edit":edit,"legacy":{"writing":{"typewriter":true}}}),
    )?;
    assert_eq!(prefs["application"]["writing"]["typewriter"], true);
    let key = vault.preference_key.clone();
    *app.state::<VaultState>().lock().expect("state") = Some(vault);
    let patch = json!({"vaultKey":key,"scope":"vault","edit":{"section":"chapter_health","key":"enabled","value":false}});
    let result = settings(patch.clone())?;
    assert_eq!(result["effective"]["proofreading"]["language"], "UK");
    assert_eq!(result["effective"]["chapter_health"]["enabled"], false);
    assert_eq!(result["application"]["chapter_health"]["enabled"], true);
    assert!(call("open_preferences", json!({"vaultKey":"stale"})).is_err());
    let path = root.join(".threadmark/settings.toml");
    fs::write(&path, "invalid =")?;
    assert!(settings(patch).is_err());
    assert_eq!(fs::read_to_string(path)?, "invalid =");
    call("enable_commands", json!({"enabled":["trash"]}))?;
    let sheet = call(
        "create_sheet",
        json!({"name":"Mara","aliases":[],"kind":"person"}),
    )?;
    let path = &sheet["path"];
    call("sheet_references", json!({"path":path}))?;
    for action in ["restore_sheet", "purge_sheet"] {
        call("trash_sheet", json!({"path":path}))?;
        let trash = call("list_sheet_trash", json!({}))?;
        assert_eq!(trash[0]["path"], *path);
        call(action, json!({"id":trash[0]["id"]}))?;
        assert_eq!(call("list_sheet_trash", json!({}))?, json!([]));
    }
    Ok(())
}
