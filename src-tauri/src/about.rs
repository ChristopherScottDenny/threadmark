use std::{path::Path, process::Command};
use tauri::Manager;

#[tauri::command]
pub(crate) async fn open_subscription() -> Result<(), String> {
    launch(Page::Newsletter.command())
}

#[tauri::command]
pub(crate) async fn open_support() -> Result<(), String> {
    launch(Page::Support.command())
}

enum Page {
    Newsletter,
    Support,
}

impl Page {
    fn command(self) -> Command {
        let url = match self {
            Self::Newsletter => "https://buttondown.com/threadmark",
            Self::Support => "https://ko-fi.com/christopherdenny",
        };
        // Keep the browser destination fixed. No URL or vault data comes from the webview.
        #[cfg(target_os = "macos")]
        let launcher = "open";
        #[cfg(windows)]
        let launcher = "explorer.exe";
        #[cfg(not(any(target_os = "macos", windows)))]
        let launcher = "xdg-open";
        let mut command = Command::new(launcher);
        command.arg(url);
        command
    }
}

fn launch(mut command: Command) -> Result<(), String> {
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    #[cfg(windows)]
    std::thread::spawn(move || child.wait());
    #[cfg(not(windows))]
    if !child.wait().map_err(|e| e.to_string())?.success() {
        return Err("Could not open browser".into());
    }
    Ok(())
}

#[derive(serde::Serialize)]
pub(crate) struct BuildInfo {
    version: &'static str,
    core: &'static str,
    built_at: &'static str,
    target: &'static str,
    profile: &'static str,
    tauri: &'static str,
}

#[tauri::command]
pub(crate) fn build_info() -> BuildInfo {
    BuildInfo {
        version: env!("CARGO_PKG_VERSION"),
        core: threadmark_core::version(),
        built_at: env!("THREADMARK_BUILD_TIME"),
        target: env!("THREADMARK_TARGET"),
        profile: env!("THREADMARK_PROFILE"),
        tauri: tauri::VERSION,
    }
}

// Only fixed distribution resources may be read from the webview.
#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Notice {
    Rust,
    Frontend,
    Runtime,
    RuntimeDependencies,
}

impl Notice {
    fn read(self, root: &Path) -> Result<String, String> {
        let path = match self {
            Self::Rust => "licenses/RUST-NOTICES.txt",
            Self::Frontend => "licenses/frontend-licenses.txt",
            Self::Runtime => "runtime/LICENSE",
            Self::RuntimeDependencies => "runtime/ThirdPartyNotices.txt",
        };
        std::fs::read_to_string(root.join(path)).map_err(|_| {
            format!("Could not read {path}. This file is included in packaged builds.")
        })
    }
}

#[tauri::command]
pub(crate) async fn read_notice<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    notice: Notice,
) -> Result<String, String> {
    let root = app.path().resource_dir().map_err(|e| e.to_string())?;
    notice.read(&root)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_commands_use_only_the_expected_destination() {
        for (page, url) in [
            (Page::Support, "https://ko-fi.com/christopherdenny"),
            (Page::Newsletter, "https://buttondown.com/threadmark"),
        ] {
            let command = page.command();
            assert_eq!(
                command.get_args().collect::<Vec<_>>(),
                [std::ffi::OsStr::new(url)]
            );
        }
    }

    #[test]
    fn missing_browser_launcher_reports_an_error() -> std::io::Result<()> {
        let dir = tempfile::tempdir()?;
        assert!(launch(Command::new(dir.path().join("missing"))).is_err());
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn browser_launcher_checks_exit_status() {
        assert!(launch(Command::new("true")).is_ok());
        assert_eq!(
            launch(Command::new("false")),
            Err("Could not open browser".into())
        );
    }

    #[test]
    fn build_metadata_and_fixed_notice_paths() -> std::io::Result<()> {
        let info = build_info();
        assert!(info.built_at.parse::<u64>().is_ok());
        assert!(info.core.starts_with(info.version));
        assert!(info.target.starts_with(std::env::consts::ARCH));
        assert!(serde_json::from_str::<Notice>(r#""../../private""#).is_err());
        let dir = tempfile::tempdir()?;
        for (id, path) in [
            ("rust", "licenses/RUST-NOTICES.txt"),
            ("frontend", "licenses/frontend-licenses.txt"),
            ("runtime", "runtime/LICENSE"),
            ("runtime_dependencies", "runtime/ThirdPartyNotices.txt"),
        ] {
            let notice: Notice = serde_json::from_value(id.into())?;
            let file = dir.path().join(path);
            std::fs::create_dir_all(file.parent().expect("resource directory"))?;
            std::fs::write(file, id)?;
            assert_eq!(notice.read(dir.path()).as_deref(), Ok(id));
        }
        Ok(())
    }
}
