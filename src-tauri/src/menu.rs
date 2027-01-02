use tauri::{
    menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu},
    AppHandle, Emitter, Wry,
};

/// Build the native menus from the shared desktop command definitions.
pub fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::default(app)?;
    // Tauri omits File on Linux and View outside macOS.
    #[cfg(target_os = "linux")]
    menu.insert(&Submenu::new(app, "File", true)?, 0)?;
    #[cfg(not(target_os = "macos"))]
    menu.insert(&Submenu::new(app, "View", true)?, 2)?;
    let commands: Vec<Command> =
        serde_json::from_str(include_str!("../../src/desktopCommands.json"))
            .expect("bundled desktop command registry");
    let position = if cfg!(target_os = "macos") { 4 } else { 3 };
    for (offset, name) in ["Manuscript", "Format", "Tools", "History"]
        .iter()
        .enumerate()
    {
        menu.insert(&Submenu::new(app, *name, true)?, position + offset)?;
    }
    for entry in menu.items()? {
        let MenuItemKind::Submenu(sub) = entry else {
            continue;
        };
        let name = sub.text()?;
        let application = cfg!(target_os = "macos") && name == app.package_info().name;
        if application || (!cfg!(target_os = "macos") && name == "File") {
            // The default Quit terminates the app directly. Request a close instead
            // so both editors finish saving before the main window is destroyed.
            // Tauri puts Quit last on macOS and Windows and omits it on Linux.
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            if let Some(last) = sub.items()?.len().checked_sub(1) {
                sub.remove_at(last)?;
            }
            let label = if application {
                format!("Quit {}", app.package_info().name)
            } else {
                "Quit".to_owned()
            };
            sub.append(&MenuItem::with_id(
                app,
                "quit-main",
                label,
                true,
                Some("CmdOrCtrl+Q"),
            )?)?;
        }
        if name == "Edit" {
            // Use ProseMirror history while retaining the OS clipboard actions.
            sub.remove_at(0)?;
            sub.remove_at(0)?;
        }
        if application || (!cfg!(target_os = "macos") && name == "Help") {
            sub.remove_at(0)?;
        }
        let mut at = 0;
        let mut previous = "";
        for command in &commands {
            let belongs = match command.id.as_str() {
                "settings" => application || (!cfg!(target_os = "macos") && name == "Edit"),
                "about" => application || (!cfg!(target_os = "macos") && name == "Help"),
                _ => command.group == name,
            };
            if !belongs {
                continue;
            }
            if at > 0
                && (command.group != previous
                    || matches!(
                        command.id.as_str(),
                        "new-chapter" | "save" | "find" | "focus" | "quote" | "trash"
                    ))
            {
                sub.insert(&PredefinedMenuItem::separator(app)?, at)?;
                at += 1;
            }
            let key = command.key.as_ref().map(|key| format!("CmdOrCtrl+{key}"));
            let item = MenuItem::with_id(
                app,
                format!("writer-{}", command.id),
                &command.label,
                command.scope.is_none(),
                key.as_deref(),
            )?;
            sub.insert(&item, at)?;
            at += 1;
            previous = &command.group;
        }
        if at > 0 && sub.items()?.len() > at && !application && name != "Edit" {
            sub.insert(&PredefinedMenuItem::separator(app)?, at)?;
        }
    }
    Ok(menu)
}

#[derive(serde::Deserialize)]
struct Command {
    id: String,
    group: String,
    label: String,
    key: Option<String>,
    scope: Option<String>,
}

/// Enable only the writer actions available in the active editor context.
#[tauri::command]
pub fn enable_commands<R: tauri::Runtime>(
    app: AppHandle<R>,
    enabled: std::collections::HashSet<String>,
) -> Result<(), String> {
    let Some(menu) = app.menu() else {
        return Ok(());
    };
    for entry in menu.items().map_err(|e| e.to_string())? {
        let MenuItemKind::Submenu(sub) = entry else {
            continue;
        };
        for child in sub.items().map_err(|e| e.to_string())? {
            if let MenuItemKind::MenuItem(item) = child {
                if let Some(action) = item.id().as_ref().strip_prefix("writer-") {
                    item.set_enabled(enabled.contains(action))
                        .map_err(|e| e.to_string())?;
                }
            }
        }
    }
    Ok(())
}

/// Forward native writer menu selections to the frontend.
pub fn handle(app: &AppHandle, event: tauri::menu::MenuEvent) {
    if event.id().as_ref() == "quit-main" {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            if let Err(error) = window.close() {
                eprintln!("Could not close the editor: {error}");
            }
        }
        return;
    }
    if let Some(action) = event.id().as_ref().strip_prefix("writer-") {
        if let Err(error) = app.emit("writer-action", action) {
            eprintln!("Could not deliver menu action: {error}");
        }
    }
}
