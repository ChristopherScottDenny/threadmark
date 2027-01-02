//! Verify native desktop menu commands and their delivery to the editor.

use threadmark_desktop::menu;

fn main() -> tauri::Result<()> {
    use tauri::{
        menu::{MenuEvent, MenuItemKind},
        Listener,
    };
    #[cfg(target_os = "linux")]
    if std::env::var_os("DISPLAY").is_none() && std::env::var_os("WAYLAND_DISPLAY").is_none() {
        eprintln!("Run under xvfb-run or a graphical session to test GTK menus.");
        return Ok(());
    }
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let app = threadmark_desktop::desktop_builder().build(context)?;
    let menu = app.menu().expect("application menu");
    let mut actions = Vec::new();
    let mut quit_groups = Vec::new();
    for item in menu.items()? {
        if let MenuItemKind::Submenu(submenu) = item {
            for entry in submenu.items()? {
                if entry.id().as_ref() == "quit-main" {
                    quit_groups.push(submenu.text()?);
                }
                if let Some(id) = entry.id().as_ref().strip_prefix("writer-") {
                    actions.push((submenu.text()?, id.to_owned()));
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    assert_eq!(quit_groups, [app.package_info().name.as_str()]);
    #[cfg(not(target_os = "macos"))]
    assert_eq!(quit_groups, ["File"]);
    let expected: &[(&str, &[&str])] = &[
        #[cfg(target_os = "macos")]
        (app.package_info().name.as_str(), &["settings", "about"]),
        (
            "File",
            &[
                "create",
                "open",
                "quick-start",
                "vaults",
                "close-vault",
                "new-chapter",
                "files",
                "save",
                "export",
            ],
        ),
        (
            "Edit",
            &["undo", "redo", "find", "search", "search-selection"],
        ),
        #[cfg(not(target_os = "macos"))]
        ("Edit", &["settings"]),
        (
            "View",
            &[
                "palette",
                "explorer",
                "properties",
                "properties-tab",
                "entities",
                "timeline",
                "split",
                "focus",
                "typewriter",
                "theme",
                "zoom-in",
                "zoom-out",
                "zoom-reset",
                "appearance",
            ],
        ),
        (
            "Manuscript",
            &[
                "organize", "add-act", "scene", "beat", "chapter", "book", "goal",
            ],
        ),
        (
            "Format",
            &[
                "bold",
                "italic",
                "strike",
                "code",
                "quote",
                "bullet-list",
                "ordered-list",
                "0",
                "1",
                "2",
                "3",
            ],
        ),
        ("Tools", &["proofreading", "analyze", "templates", "model"]),
        (
            "History",
            &["revision", "diff", "history", "trash", "manuscript-trash"],
        ),
        (
            "Help",
            &["guide", "release-notes", "subscribe", "support", "help"],
        ),
        #[cfg(not(target_os = "macos"))]
        ("Help", &["about"]),
    ];
    let expected = expected
        .iter()
        .flat_map(|(group, ids)| {
            ids.iter()
                .map(move |id| (group.to_string(), id.to_string()))
        })
        .collect::<Vec<_>>();
    assert_eq!(actions, expected);
    menu::enable_commands(app.handle().clone(), ["organize".to_owned()].into())
        .expect("update menu");
    for id in ["organize", "export"] {
        let mut enabled = None;
        for entry in menu.items()? {
            if let MenuItemKind::Submenu(sub) = entry {
                if let Some(MenuItemKind::MenuItem(item)) = sub.get(&format!("writer-{id}")) {
                    enabled = Some(item.is_enabled()?);
                }
            }
        }
        assert_eq!(enabled, Some(id == "organize"));
    }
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
