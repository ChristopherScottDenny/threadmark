#![allow(missing_docs)]

use std::{fs, process::Command};

fn run(args: &[&std::ffi::OsStr]) -> std::process::Output {
    Command::new(env!("CARGO_BIN_EXE_threadmark"))
        .args(args)
        .output()
        .unwrap()
}

#[test]
fn index_rebuild_and_status() {
    let vault = std::env::temp_dir().join(format!("threadmark-cli-index-{}", std::process::id()));
    let _ = fs::remove_dir_all(&vault);
    fs::create_dir_all(&vault).unwrap();
    fs::write(vault.join("a.md"), "Hi [[Elena]].").unwrap();

    let out = run(&["index".as_ref(), "status".as_ref(), vault.as_os_str()]);
    assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "missing");

    let out = run(&["index".as_ref(), "rebuild".as_ref(), vault.as_os_str()]);
    assert!(out.status.success(), "{out:?}");
    assert!(String::from_utf8_lossy(&out.stdout).contains("1 documents, 1 entities, 1 links"));

    let out = run(&[
        "index".as_ref(),
        "status".as_ref(),
        vault.as_os_str(),
        "--json".as_ref(),
    ]);
    assert!(String::from_utf8_lossy(&out.stdout).contains("\"state\":\"valid\""));

    fs::write(
        vault.join("b.md"),
        "---\nentities:\n  - {name: Elena, type: person}\n---\n",
    )
    .unwrap();
    fs::write(
        vault.join("c.md"),
        "---\nentities:\n  - {name: elena, type: place}\n---\n",
    )
    .unwrap();
    let out = run(&["index".as_ref(), "rebuild".as_ref(), vault.as_os_str()]);
    assert_eq!(out.status.code(), Some(3), "{out:?}");
    assert!(String::from_utf8_lossy(&out.stdout).contains("conflict: elena kind"));

    let out = run(&["index".as_ref(), "bogus".as_ref(), vault.as_os_str()]);
    assert_eq!(out.status.code(), Some(2));
    fs::remove_dir_all(&vault).unwrap();
}
