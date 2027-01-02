//! Prepare build metadata and Tauri resources.

use std::time::{SystemTime, UNIX_EPOCH};

fn main() {
    println!("cargo:rerun-if-env-changed=SOURCE_DATE_EPOCH");
    println!("cargo:rerun-if-env-changed=THREADMARK_PACKAGE_TIME");
    for path in [
        "src",
        "../src",
        "../crates/core/src",
        "Cargo.lock",
        "../pnpm-lock.yaml",
    ] {
        println!("cargo:rerun-if-changed={path}");
    }
    let timestamp = std::env::var("SOURCE_DATE_EPOCH")
        .or_else(|_| std::env::var("THREADMARK_PACKAGE_TIME"))
        .map(|s| s.parse::<u64>().expect("Build time must be Unix seconds"))
        .unwrap_or_else(|_| {
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs()
        });
    println!("cargo:rustc-env=THREADMARK_BUILD_TIME={timestamp}");
    println!(
        "cargo:rustc-env=THREADMARK_TARGET={}",
        std::env::var("TARGET").expect("Cargo target")
    );
    println!(
        "cargo:rustc-env=THREADMARK_PROFILE={}",
        std::env::var("PROFILE").expect("Cargo profile")
    );
    tauri_build::build()
}
