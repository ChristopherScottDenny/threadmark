#[cfg(target_os = "macos")]
use threadmark_desktop::macos;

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
                    actions.push(id.to_owned());
                }
            }
        }
    }
    for id in [
        "revision",
        "diff",
        "draft",
        "properties",
        "save",
        "new-chapter",
        "open",
        "files",
        "undo",
        "redo",
        "theme",
        "explorer",
        "palette",
        "bold",
        "italic",
        "code",
        "0",
        "1",
        "2",
        "3",
        "strike",
        "quote",
    ] {
        assert!(actions.iter().any(|a| a == id), "missing {id}");
    }
    assert!(!actions
        .iter()
        .any(|a| matches!(a.as_str(), "4" | "5" | "6")));
    let (sender, receiver) = std::sync::mpsc::channel();
    app.listen("writer-action", move |event| {
        sender.send(event.payload().to_owned()).expect("menu event");
    });
    for id in ["unrelated", "writer-palette"] {
        macos::handle(app.handle(), MenuEvent { id: id.into() });
    }
    assert_eq!(receiver.try_recv().expect("palette action"), r#""palette""#);
    assert!(receiver.try_recv().is_err());
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn main() {}
