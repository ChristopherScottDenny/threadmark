use super::*;

#[test]
#[ignore = "requires GLiNER assets and native runtime"]
fn smoke_test() {
    let paths = Paths {
        dir: PathBuf::from(std::env::var_os("THREADMARK_TEST_MODEL").expect("model directory")),
        runtime: PathBuf::from(std::env::var_os("THREADMARK_TEST_ORT").expect("ONNX Runtime")),
    };
    let engine = Engine::default();
    let result = analyze(
        &paths,
        &engine,
        "Alice went to Paris. Alice lives in London.",
        &[],
    )
    .expect("analyze");
    assert!(result.gliner, "{:?}", result.warning);
    for finding in &result.findings {
        eprintln!("{} {:?} {}", finding.name, finding.kind, finding.count);
    }
    assert!(result
        .findings
        .iter()
        .any(|item| item.kind == EntityKind::Person));
    assert!(result
        .findings
        .iter()
        .any(|item| item.kind == EntityKind::Place));
}

#[test]
#[ignore = "downloads the pinned model into a temporary directory"]
fn download_and_analyze() {
    let tmp = tempfile::tempdir().expect("temp");
    install(tmp.path(), &ASSETS, |asset| {
        download(&ureq::Agent::new(), asset)
    })
    .expect("download");
    let paths = Paths {
        dir: tmp.path().to_owned(),
        runtime: PathBuf::from(std::env::var_os("THREADMARK_TEST_ORT").expect("runtime")),
    };
    let result =
        analyze(&paths, &Engine::default(), "Alice visited Paris.", &[]).expect("analysis");
    assert!(result.gliner, "{:?}", result.warning);
    assert!(result.findings.iter().any(|f| f.name == "Alice"));
}

#[test]
fn verified_install_preserves_prior_files_on_failure() -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    let assets = [Asset {
        name: "test",
        remote: "test",
        size: 3,
        sha: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    }];
    install(tmp.path(), &assets, |_| Ok(Box::new(&b"abc"[..])))?;
    for bad in ["abcd", "ab", "bad"] {
        assert!(install(tmp.path(), &assets, |_| Ok(Box::new(bad.as_bytes()))).is_err());
    }
    assert_eq!(fs::read(tmp.path().join("test"))?, b"abc");
    Ok(())
}

#[test]
fn dictionary_uses_aliases_and_preserves_discoveries_when_model_is_corrupt(
) -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    for folder in ["Characters", "Places"] {
        fs::create_dir_all(root.join("StoryBible").join(folder))?;
    }
    fs::write(
        root.join("StoryBible/Characters/ada.md"),
        "---\ntitle: Ada Lovelace\naliases: [Ada, Countess]\n---\n",
    )?;
    fs::write(root.join("StoryBible/Places/Blackwood-Harbor.md"), "")?;
    let entities = catalog(&crate::read_vault(root)?.files);
    let paths = Paths {
        dir: root.to_owned(),
        runtime: root.join("runtime"),
    };
    let engine = Engine::default();
    let text = "Ada met James Smith in Blackwood Harbor. The Countess smiled. Ada Lovelace.";
    let result = analyze(&paths, &engine, text, &entities)?;
    assert!(!result.gliner);
    assert!(result
        .findings
        .iter()
        .any(|f| f.name == "Ada Lovelace" && f.count == 3 && f.known));
    assert!(result
        .findings
        .iter()
        .any(|f| f.kind == EntityKind::Place && f.known));
    assert!(result
        .findings
        .iter()
        .any(|f| !f.known && f.name == "James Smith"));
    let known = DictionaryExtractor.extract("Ada", &entities)?;
    assert_eq!(summarize(&entities, known.clone(), known)[0].count, 1);
    for asset in &ASSETS {
        fs::File::create(root.join(asset.name))?.set_len(asset.size)?;
    }
    assert!(analyze(&paths, &engine, text, &entities)?.warning.is_some());
    let dictionary_only = analyze_configured(
        &paths,
        &engine,
        text,
        &entities,
        Ok(Some(EntityExtractionSettings::default())),
    )?;
    assert!(!dictionary_only.gliner);
    assert!(dictionary_only.warning.is_none());
    assert_eq!(dictionary_only.findings.len(), result.findings.len());
    fs::write(&paths.runtime, "test")?;
    let fallback = analyze(&paths, &engine, text, &entities)?;
    assert!(fallback.warning.is_some_and(|e| e.contains("verification")));
    assert_eq!(fallback.findings.len(), result.findings.len());
    Ok(())
}

#[allow(clippy::result_large_err)] // ureq fixes the middleware error type.
pub(crate) fn mock_download<R: tauri::Runtime>(
    builder: tauri::Builder<R>,
    root: &Path,
) -> tauri::Builder<R> {
    let client = ureq::builder()
        .middleware(|request: ureq::Request, _: ureq::MiddlewareNext<'_>| {
            assert!(request
                .url()
                .ends_with(&format!("{VERSION}/tokenizer.json")));
            ureq::Response::new(200, "OK", "corrupt")
        })
        .build();
    builder.manage(client).manage(Paths {
        dir: root.join("models"),
        runtime: root.join("mock-runtime"),
    })
}

#[test]
#[allow(clippy::result_large_err)] // ureq fixes the middleware error type.
fn failed_download_reports_only_asset_name() {
    let client = ureq::builder()
        .middleware(|_: ureq::Request, _: ureq::MiddlewareNext<'_>| {
            Err(ureq::Error::Status(
                500,
                ureq::Response::new(500, "Failure", "test").expect("response"),
            ))
        })
        .build();
    let error = download(&client, &ASSETS[1]).err().expect("download error");
    assert!(error.contains("model_int8.onnx"));
}

#[test]
fn shared_alias_is_not_assigned_to_the_wrong_character() -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    let dir = tmp.path().join("StoryBible/Characters");
    fs::create_dir_all(&dir)?;
    for name in ["alex-smith", "alex-white"] {
        fs::write(
            dir.join(format!("{name}.md")),
            "---\naliases: [Alex]\n---\n",
        )?;
    }
    let entities = catalog(&crate::read_vault(tmp.path())?.files);
    let matches = DictionaryExtractor.extract("Alex", &entities)?;
    let findings = summarize(&entities, matches, vec![]);
    assert_eq!(findings[0].name, "Alex");
    assert!(!findings[0].known);
    Ok(())
}

#[test]
fn model_location_is_versioned_and_outside_the_vault() -> Result<(), String> {
    let app = tauri::test::mock_app();
    let local = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    // The release test executable is outside an app bundle. Supply its resource root.
    let bundle = tempfile::tempdir().map_err(|e| e.to_string())?;
    let resources = bundle.path().join("Resources");
    let paths = Paths::from_dirs(local.clone(), Some(resources.clone()));
    let parent = if cfg!(target_os = "macos") {
        "../Frameworks"
    } else {
        "runtime"
    };
    assert_eq!(
        paths.runtime.parent(),
        Some(resources.join(parent).as_path())
    );
    assert_eq!(paths.dir, local.join("models").join(VERSION));
    let dev = Paths::from_dirs(local, None);
    assert_eq!(dev.dir, paths.dir);
    assert_eq!(dev.runtime.file_name(), paths.runtime.file_name());
    assert!(dev
        .runtime
        .starts_with(Path::new(env!("CARGO_MANIFEST_DIR")).join("runtime")));
    assert!(paths.runtime.is_absolute());
    assert_eq!(
        paths.runtime.file_name().and_then(|name| name.to_str()),
        Some(if cfg!(target_os = "macos") {
            "libonnxruntime.dylib"
        } else if cfg!(windows) {
            "onnxruntime.dll"
        } else {
            "libonnxruntime.so"
        })
    );
    Ok(())
}

#[test]
fn ner_preferences_validate_before_replacing_existing_settings(
) -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    let file = tmp.path().join("config/settings.toml");
    assert!(preferences::read(&file)?.1.is_none());
    let mut settings = EntityExtractionSettings::default();
    preferences::save(&file, settings.clone())?;
    assert_eq!(preferences::read(&file)?.1, Some(settings.clone()));
    let original = fs::read(&file)?;
    settings.labels = vec![" ".into()];
    assert!(preferences::save(&file, settings.clone()).is_err());
    settings.labels = vec!["person".into()];
    settings.model_path = Some(PathBuf::new());
    assert!(preferences::save(&file, settings).is_err());
    assert_eq!(fs::read(&file)?, original);
    fs::write(&file, "[invalid")?;
    assert!(preferences::save(&file, EntityExtractionSettings::default()).is_err());
    assert_eq!(fs::read_to_string(&file)?, "[invalid");
    Ok(())
}

#[test]
fn item_sheets_stay_out_of_chapter_analysis() -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    threadmark_core::Vault::init(root)?;
    std::fs::write(root.join("Chapters/a.md"), "Compass")?;
    std::fs::write(
        root.join("StoryBible/Items/Compass.md"),
        "---\ntype: object\n---",
    )?;
    let vault = crate::read_vault(root)?;
    assert_eq!(catalog(&vault.files)[0].kind, EntityKind::Object);
    let state = std::sync::Arc::new(std::sync::Mutex::new(Some(vault)));
    assert!(chapter_catalog(&state, 0)?.is_empty());
    Ok(())
}
