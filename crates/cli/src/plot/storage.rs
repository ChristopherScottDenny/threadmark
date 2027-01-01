use super::{fail, Files, ResultCli};
use std::{fs, path::Path};
use threadmark_core::manuscript;

pub(super) fn load(root: &Path) -> ResultCli<(Files, Vec<String>)> {
    let dir = root.join("Plot Threads");
    if dir.is_symlink() {
        return Err(fail("Linked Plot Threads directory"));
    }
    let mut files = Files::new();
    let mut order = Vec::new();
    for c in manuscript::chapters(root, false).map_err(fail)? {
        files.insert(
            c.path.clone(),
            fs::read_to_string(root.join(&c.path)).map_err(fail)?,
        );
        order.push(c.path);
    }
    if dir.try_exists().map_err(fail)? {
        for entry in fs::read_dir(dir).map_err(fail)? {
            let entry = entry.map_err(fail)?;
            if !entry
                .path()
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("md"))
            {
                continue;
            }
            if !entry.file_type().map_err(fail)?.is_file() {
                return Err(fail("Expected a regular plot file"));
            }
            let name = entry
                .file_name()
                .into_string()
                .map_err(|_| fail("Invalid plot filename"))?;
            files.insert(
                format!("Plot Threads/{name}"),
                fs::read_to_string(entry.path()).map_err(fail)?,
            );
        }
    }
    Ok((files, order))
}

pub(super) fn save(root: &Path, before: &Files, after: &Files, changed: &[String]) -> ResultCli {
    threadmark_core::reorder::save(root, before, after, changed).map_err(fail)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_second_file_rolls_back_first_without_overwriting_external_changes() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        fs::create_dir(root.join("Chapters")).unwrap();
        let keys = ["Chapters/a.md".to_string(), "Chapters/b.md".to_string()];
        let mut before = Files::new();
        let mut after = Files::new();
        for name in &keys {
            before.insert(name.clone(), "Original".into());
            after.insert(name.clone(), "Changed".into());
            fs::write(root.join(name), "Original").unwrap();
        }
        fs::write(root.join(&keys[1]), "External").unwrap();
        assert!(save(&root, &before, &after, &keys).is_err());
        assert_eq!(fs::read_to_string(root.join(&keys[0])).unwrap(), "Original");
        assert_eq!(fs::read_to_string(root.join(&keys[1])).unwrap(), "External");
    }
}
