//! Offline example shared by the CLI and desktop vault manager.
use crate::{error::Result, Vault};
use std::{fs, io, path::Path};

// Keep an explicit list so local drafts, vault IDs and caches cannot ship by accident.
macro_rules! manuscript {
    ($($path:literal),+ $(,)?) => {
        &[$(($path, include_str!(concat!("../../../examples/janus/", $path)))),+]
    };
}

const FILES: &[(&str, &str)] = manuscript![
    "book.yaml",
    "Acts.md",
    "Chapters/01.md",
    "Chapters/02.md",
    "Chapters/03.md",
    "Chapters/04.md",
    "Chapters/05.md",
    "Plot Threads/21800ddd-4751-57bd-925f-87fbc6cf8c63.md",
    "Plot Threads/6b9f7473-0a7e-53ba-b55e-5225cc331171.md",
    "Plot Threads/888a6fc1-ca18-5c4d-a588-908d1b2fc7d3.md",
    "Plot Threads/ce4414c6-2a00-5f3f-b52f-484e3e17a1a6.md",
    "Plot Threads/f8357735-1366-59f1-bb2d-9f4e099ece6b.md",
    "StoryBible/Characters/Adrian Shaw.md",
    "StoryBible/Characters/Caleb Voss.md",
    "StoryBible/Characters/Elias Voss.md",
    "StoryBible/Characters/Ethan Park.md",
    "StoryBible/Characters/Evelyn Marsh.md",
    "StoryBible/Characters/Lena Ortiz.md",
    "StoryBible/Characters/Mara Ellison.md",
    "StoryBible/Characters/Martin Cole.md",
    "StoryBible/Characters/Nolan Voss.md",
    "StoryBible/Characters/Priya Raman.md",
    "StoryBible/Characters/Ruth Bell.md",
    "StoryBible/Items/Brass key.md",
    "StoryBible/Items/Elias's notebook.md",
    "StoryBible/Items/Inspection drone.md",
    "StoryBible/Items/Rescue log.md",
    "StoryBible/Items/Revision requests.md",
    "StoryBible/Places/Duluth.md",
    "StoryBible/Places/Harbor Lockup.md",
    "StoryBible/Places/Palisades headquarters.md",
    "StoryBible/Places/Split Rock Lighthouse.md",
    "StoryBible/Places/The Lighthouse.md",
    "StoryBible/Places/Voss cabin.md",
];

impl Vault {
    /// Initialize The Dead Man's Key in a new or empty directory.
    pub fn init_with_example(root: impl AsRef<Path>) -> Result<Self> {
        let root = root.as_ref();
        Self::check_example_destination(root)?;
        let vault = Self::init(root)?;
        fs::create_dir(root.join("Plot Threads"))?;
        for (relative, text) in FILES {
            use io::Write;
            fs::File::create_new(root.join(relative))?.write_all(text.as_bytes())?;
        }
        Ok(vault)
    }

    /// Check the example destination without creating files (also used by dry runs).
    pub fn check_example_destination(root: &Path) -> Result<()> {
        if root.is_symlink() || (root.try_exists()? && fs::read_dir(root)?.next().is_some()) {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "Choose a new or empty folder for the example vault.",
            )
            .into());
        }
        Ok(())
    }
}
