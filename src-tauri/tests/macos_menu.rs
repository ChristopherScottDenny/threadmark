#[cfg(target_os = "macos")]
use threadmark_desktop::menu;

#[cfg(target_os = "macos")]
fn main() -> tauri::Result<()> {
    use tauri::{
        menu::{MenuEvent, MenuItemKind},
        Listener,
    };
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let app = threadmark_desktop::desktop_builder().build(context)?;
    let menu = app.menu().expect("application menu");
    let mut actions = Vec::new();
    for item in menu.items()? {
        if let MenuItemKind::Submenu(submenu) = item {
            for entry in submenu.items()? {
                if let Some(id) = entry.id().as_ref().strip_prefix("writer-") {
                    actions.push((submenu.text()?, id.to_owned()));
                }
            }
        }
    }
    let expected: &[(&str, &[&str])] = &[
        (app.package_info().name.as_str(), &["about"]),
        (
            "File",
            &[
                "create",
                "open",
                "vaults",
                "book",
                "close-vault",
                "new-chapter",
                "files",
                "find",
                "search",
                "search-selection",
                "save",
                "revision",
                "diff",
                "settings",
                "model",
            ],
        ),
        ("Edit", &["undo", "redo"]),
        ("Writing", &["scene", "goal", "analyze"]),
        (
            "Format",
            &[
                "bold", "italic", "strike", "code", "quote", "0", "1", "2", "3",
            ],
        ),
        (
            "View",
            &[
                "palette",
                "explorer",
                "properties",
                "properties-tab",
                "entities",
                "split",
                "focus",
                "typewriter",
                "theme",
            ],
        ),
        ("Help", &["guide", "help"]),
    ];
    let expected = expected
        .iter()
        .flat_map(|(group, ids)| {
            ids.iter()
                .map(move |id| (group.to_string(), id.to_string()))
        })
        .collect::<Vec<_>>();
    assert_eq!(actions, expected);
    let (sender, receiver) = std::sync::mpsc::channel();
    app.listen("writer-action", move |event| {
        sender.send(event.payload().to_owned()).expect("menu event");
    });
    for id in ["unrelated", "writer-palette"] {
        menu::handle(app.handle(), MenuEvent { id: id.into() });
    }
    assert_eq!(receiver.try_recv().expect("palette action"), r#""palette""#);
    assert!(receiver.try_recv().is_err());
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn main() {}
