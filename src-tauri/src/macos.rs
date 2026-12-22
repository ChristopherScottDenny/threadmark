use tauri::{
    menu::{Menu, MenuItem, MenuItemKind, Submenu},
    AppHandle, Emitter, Wry,
};

pub fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::default(app)?;
    let item = |id: &str, title: &str, shortcut: &str| {
        MenuItem::with_id(app, format!("writer-{id}"), title, true, Some(shortcut))
    };
    let action = |id: &str, title: &str| {
        MenuItem::with_id(app, format!("writer-{id}"), title, true, None::<&str>)
    };
    for entry in menu.items()? {
        let MenuItemKind::Submenu(sub) = entry else {
            continue;
        };
        match sub.text()?.as_str() {
            "File" => sub.insert_items(
                &[
                    &action("create", "New Vault…")?,
                    &item("open", "Open Vault…", "Cmd+O")?,
                    &action("new-chapter", "New Chapter")?,
                    &item("files", "Choose File…", "Cmd+P")?,
                    &item("save", "Save", "Cmd+S")?,
                    &action("revision", "Save Revision…")?,
                    &action("diff", "Review Changes…")?,
                    &action("draft", "Return to Draft")?,
                ],
                0,
            )?,
            "Edit" => {
                // Route Undo and Redo to ProseMirror's history instead of AppKit's.
                sub.remove_at(0)?;
                sub.remove_at(0)?;
                sub.insert_items(
                    &[
                        &item("undo", "Undo", "Cmd+Z")?,
                        &item("redo", "Redo", "Cmd+Shift+Z")?,
                    ],
                    0,
                )?;
            }
            "View" => sub.insert_items(
                &[
                    &item("explorer", "Toggle File Explorer", "Cmd+Backslash")?,
                    &action("properties", "Toggle Document Properties")?,
                    &item("palette", "Command Palette…", "Cmd+Shift+P")?,
                    &item("theme", "Toggle Dark Mode", "Cmd+Shift+D")?,
                ],
                0,
            )?,
            _ => {}
        }
    }
    let format = Submenu::with_items(
        app,
        "Format",
        true,
        &[
            &item("bold", "Bold", "Cmd+B")?,
            &item("italic", "Italic", "Cmd+I")?,
            &item("strike", "Strikethrough", "Cmd+Shift+X")?,
            &item("quote", "Blockquote", "Cmd+Shift+Period")?,
            &item("code", "Inline Code", "Cmd+E")?,
            &item("0", "Paragraph", "Cmd+Alt+0")?,
        ],
    )?;
    for level in 1..=3 {
        format.append(&item(
            &level.to_string(),
            &format!("Heading {level}"),
            &format!("Cmd+Alt+{level}"),
        )?)?;
    }
    menu.insert(&format, 3)?;
    Ok(menu)
}

pub fn handle(app: &AppHandle, event: tauri::menu::MenuEvent) {
    if let Some(action) = event.id().as_ref().strip_prefix("writer-") {
        if let Err(error) = app.emit("writer-action", action) {
            eprintln!("Could not deliver menu action: {error}");
        }
    }
}
