//! Exposes the current Git revision to the core crate at compile time.

use std::process::Command;

fn main() {
    watch_git_revision_files();
    println!("cargo:rerun-if-env-changed=GITHUB_SHA");

    let revision = std::env::var("GITHUB_SHA")
        .ok()
        .filter(|sha| !sha.is_empty())
        .or_else(git_revision)
        .map(|sha| sha.chars().take(7).collect::<String>())
        .filter(|sha| !sha.is_empty())
        .unwrap_or_else(|| "unknown".to_owned());

    println!("cargo:rustc-env=THREADMARK_GIT_HASH={revision}");
}

fn watch_git_revision_files() {
    let manifest_dir = std::env::var_os("CARGO_MANIFEST_DIR").unwrap_or_default();
    let head_ref = git_output(&["symbolic-ref", "--quiet", "HEAD"]);
    for git_path_name in std::iter::once("HEAD".to_owned()).chain(head_ref) {
        let Some(git_path) = git_path(&git_path_name) else {
            continue;
        };
        let path = std::path::Path::new(&git_path);
        let path = if path.is_absolute() {
            path.to_path_buf()
        } else {
            std::path::Path::new(&manifest_dir).join(path)
        };
        println!("cargo:rerun-if-changed={}", path.display());
    }
}

fn git_path(name: &str) -> Option<String> {
    git_output(&["rev-parse", "--git-path", name])
}

fn git_output(args: &[&str]) -> Option<String> {
    let output = Command::new("git").args(args).output().ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8(output.stdout)
        .ok()
        .map(|path| path.trim().to_owned())
}

fn git_revision() -> Option<String> {
    let output = Command::new("git")
        .args(["rev-parse", "--short=7", "HEAD"])
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    String::from_utf8(output.stdout)
        .ok()
        .map(|revision| revision.trim().to_owned())
        .filter(|revision| !revision.is_empty())
}
