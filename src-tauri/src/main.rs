//! Launch the Threadmark desktop application.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() -> tauri::Result<()> {
    threadmark_desktop::desktop_builder().run(tauri::generate_context!())
}
