use tauri::{
    menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu},
    AppHandle, Emitter, Wry,
};

pub fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::default(app)?;
    // Tauri omits File on Linux and View outside macOS.
    #[cfg(target_os = "linux")]
    menu.insert(&Submenu::new(app, "File", true)?, 0)?;
    #[cfg(not(target_os = "macos"))]
    menu.insert(&Submenu::new(app, "View", true)?, 2)?;
    let separator = || PredefinedMenuItem::separator(app);
    let item = |id: &str, title: &str, shortcut: &str| {
        MenuItem::with_id(
            app,
            format!("writer-{id}"),
            title,
            true,
            cfg!(target_os = "macos").then_some(shortcut),
        )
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
                    &item("vaults", "Switch Vault…", "Cmd+Shift+O")?,
                    &action("book", "Book Properties…")?,
                    &action("close-vault", "Close Vault")?,
                    &separator()?,
                    &action("new-chapter", "New Chapter")?,
                    &item("files", "Quick Open…", "Cmd+P")?,
                    &item("find", "Find in Document…", "Cmd+F")?,
                    &item("search", "Search Entire Vault…", "Cmd+Shift+F")?,
                    &action("search-selection", "Search for Selected Text")?,
                    &separator()?,
                    &item("save", "Save", "Cmd+S")?,
                    &action("revision", "Save Revision…")?,
                    &action("diff", "Review Changes…")?,
                    &separator()?,
                    &action("settings", "Settings…")?,
                    &action("model", "Entity Model Settings…")?,
                    #[cfg(not(target_os = "linux"))]
                    &separator()?,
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
                    &item("palette", "Command Palette…", "Cmd+Shift+P")?,
                    &separator()?,
                    &item("explorer", "Toggle File Explorer", "Cmd+Backslash")?,
                    &action("properties", "Toggle Document Properties")?,
                    &item(
                        "properties-tab",
                        "Toggle Properties Tab",
                        "Cmd+Shift+Backslash",
                    )?,
                    &item("entities", "Toggle Entities Tab", "Cmd+Shift+E")?,
                    &action("split", "Toggle Split View")?,
                    &separator()?,
                    &item("focus", "Toggle Focus Mode", "Cmd+Shift+J")?,
                    &item("typewriter", "Toggle Typewriter Scrolling", "Cmd+Shift+T")?,
                    &item("theme", "Toggle Dark Mode", "Cmd+Shift+D")?,
                    #[cfg(target_os = "macos")]
                    &separator()?,
                ],
                0,
            )?,
            #[cfg(target_os = "macos")]
            name if name == app.package_info().name => {
                sub.remove_at(0)?;
                sub.insert(&action("about", "About Threadmark")?, 0)?;
            }
            "Help" => {
                #[cfg(not(target_os = "macos"))]
                {
                    sub.remove_at(0)?;
                    sub.insert(&action("about", "About Threadmark")?, 0)?;
                }
                sub.insert(&action("help", "Keyboard Shortcuts…")?, 0)?;
                sub.insert(&action("guide", "Writer’s Guide")?, 0)?;
            }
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
            &item("code", "Inline Code", "Cmd+E")?,
            &separator()?,
            &item("quote", "Blockquote", "Cmd+Shift+Period")?,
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
    let writing = Submenu::with_items(
        app,
        "Writing",
        true,
        &[
            &action("scene", "Insert Scene Break")?,
            &action("goal", "Set Writing Goal")?,
            &action("analyze", "Analyze Chapter")?,
        ],
    )?;
    let position = if cfg!(target_os = "macos") { 3 } else { 2 };
    menu.insert(&writing, position)?;
    menu.insert(&format, position + 1)?;
    Ok(menu)
}

pub fn handle(app: &AppHandle, event: tauri::menu::MenuEvent) {
    if let Some(action) = event.id().as_ref().strip_prefix("writer-") {
        if let Err(error) = app.emit("writer-action", action) {
            eprintln!("Could not deliver menu action: {error}");
        }
    }
}
