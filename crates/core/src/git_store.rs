use std::path::{Path, PathBuf};

use git2::{IndexAddOption, Oid, Repository, Status, StatusOptions};

use crate::{error::Result, parser::count_words};

/// Local Git access for a Threadmark vault.
pub struct GitStore {
    repository: Repository,
    root: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
/// The kind of change Git reports for a vault path.
pub enum FileChangeKind {
    /// A path exists in the worktree but not the current snapshot.
    Added,
    /// A path differs from its current snapshot.
    Modified,
    /// A path exists in the current snapshot but not the worktree.
    Deleted,
    /// Git detected a path rename.
    Renamed,
    /// A path changed between a file and another filesystem type.
    TypeChanged,
    /// A path has unresolved merge stages.
    Conflicted,
}

#[derive(Debug, Clone, PartialEq, Eq)]
/// Working-tree status for one path relative to the current snapshot.
pub struct FileStatus {
    /// Vault relative path using `/` separators.
    pub path: String,
    /// The detected change type.
    pub kind: FileChangeKind,
}

#[derive(Debug, Clone, PartialEq, Eq)]
/// Net prose word-count change for one Markdown file.
pub struct FileWordDiff {
    /// Vault relative path using `/` separators.
    pub path: String,
    /// Net increase in Markdown prose words relative to `HEAD`.
    pub added_words: usize,
    /// Net decrease in Markdown prose words relative to `HEAD`.
    pub deleted_words: usize,
}

/// The manuscript changes to be included in one local revision.
#[derive(serde::Serialize)]
pub struct RevisionPreview {
    /// Identifies the parent and proposed tree for stale-preview detection.
    pub token: String,
    /// Changed vault files.
    pub files: Vec<RevisionFile>,
}

/// One change included in a manuscript revision.
#[derive(serde::Serialize)]
pub struct RevisionFile {
    /// Relative vault path.
    pub path: String,
    /// New, edited or removed.
    pub change: String,
}

impl GitStore {
    /// Opens the repository at `root`, initializing one if the vault has none.
    /// Existing Git repositories are opened in place and never reinitialized.
    pub fn open(root: impl AsRef<Path>) -> Result<Self> {
        let root = root.as_ref();
        std::fs::create_dir_all(root)?;
        let repository = match Repository::open(root) {
            Ok(repository) => repository,
            Err(error) if error.code() == git2::ErrorCode::NotFound => Repository::init(root)?,
            Err(error) => return Err(error.into()),
        };
        Self::from_repository(root, repository)
    }

    /// Open a vault for history review without initializing a repository.
    pub fn open_existing(root: &Path) -> Result<Self> {
        Self::from_repository(root, Repository::open(root)?)
    }

    fn from_repository(root: &Path, repository: Repository) -> Result<Self> {
        let workdir = repository.workdir().ok_or_else(|| {
            git2::Error::from_str("Threadmark vault Git repository must have a working directory")
        })?;
        let root = std::fs::canonicalize(root)?;
        if std::fs::canonicalize(workdir)? != root {
            return Err(git2::Error::from_str(
                "Git repository working directory must be the vault root",
            )
            .into());
        }
        Ok(Self { repository, root })
    }

    /// Newest first, one entry per distinct consecutive file version on the
    /// first-parent history. Keep HEAD as the default comparison.
    pub fn file_history(&self, path: &Path) -> Result<Vec<(String, String)>> {
        let mut walk = self.repository.revwalk()?;
        if matches!(self.repository.head(), Err(e) if e.code() == git2::ErrorCode::UnbornBranch) {
            return Ok(Vec::new());
        }
        walk.push_head()?;
        walk.simplify_first_parent()?;
        let mut versions = Vec::new();
        let mut previous = None;
        for id in walk {
            let commit = self.repository.find_commit(id?)?;
            let entry = match commit.tree()?.get_path(path) {
                Ok(entry) => entry,
                Err(e) if e.code() == git2::ErrorCode::NotFound => {
                    previous = None;
                    continue;
                }
                Err(e) => return Err(e.into()),
            };
            if entry.kind() == Some(git2::ObjectType::Blob) && previous != Some(entry.id()) {
                versions.push((
                    commit.id().to_string(),
                    commit.summary()?.unwrap_or_default().to_owned(),
                ));
                previous = Some(entry.id());
            }
        }
        Ok(versions)
    }

    /// Read a committed file on the current branch without checking it out.
    pub fn historical_file(&self, path: &Path, revision: &str) -> Result<String> {
        let id = Oid::from_str(revision)?;
        let head = self.repository.head()?.peel_to_commit()?.id();
        if head != id && !self.repository.graph_descendant_of(head, id)? {
            return Err(git2::Error::from_str("Revision is outside current history").into());
        }
        let entry = self.repository.find_commit(id)?.tree()?.get_path(path)?;
        let blob = self.repository.find_blob(entry.id())?;
        Ok(std::str::from_utf8(blob.content())
            .map_err(|_| git2::Error::from_str("Historical Markdown is not UTF-8"))?
            .to_owned())
    }

    /// Returns the canonical vault root path.
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Returns changed worktree and index paths, omitting the disposable cache.
    pub fn status(&self) -> Result<Vec<FileStatus>> {
        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .include_ignored(false)
            .renames_head_to_index(true)
            .renames_index_to_workdir(true);
        let statuses = self.repository.statuses(Some(&mut options))?;
        let mut result = Vec::new();
        for entry in statuses.iter() {
            let path = entry.path()?;
            if is_cache_path(path) {
                continue;
            }
            let flags = entry.status();
            let kind = if flags.intersects(Status::CONFLICTED) {
                FileChangeKind::Conflicted
            } else if flags.intersects(Status::WT_RENAMED | Status::INDEX_RENAMED) {
                FileChangeKind::Renamed
            } else if flags.intersects(Status::WT_DELETED | Status::INDEX_DELETED) {
                FileChangeKind::Deleted
            } else if flags.intersects(Status::WT_NEW | Status::INDEX_NEW) {
                FileChangeKind::Added
            } else if flags.intersects(Status::WT_TYPECHANGE | Status::INDEX_TYPECHANGE) {
                FileChangeKind::TypeChanged
            } else {
                FileChangeKind::Modified
            };
            result.push(FileStatus {
                path: path.to_owned(),
                kind,
            });
        }
        result.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(result)
    }

    /// Returns Markdown word-count changes from the current HEAD to the worktree.
    /// Each value is the net increase or decrease in prose word count for that file.
    pub fn word_diffs(&self) -> Result<Vec<FileWordDiff>> {
        let tree = match self.repository.head() {
            Ok(head) => Some(head.peel_to_tree()?),
            Err(error) if error.code() == git2::ErrorCode::UnbornBranch => None,
            Err(error) if error.code() == git2::ErrorCode::NotFound => None,
            Err(error) => return Err(error.into()),
        };
        let mut options = git2::DiffOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .include_ignored(false)
            .show_untracked_content(true)
            .include_typechange(true)
            .include_typechange_trees(true);
        let diff = self
            .repository
            .diff_tree_to_workdir_with_index(tree.as_ref(), Some(&mut options))?;
        let mut result = Vec::new();
        for delta in diff.deltas() {
            let old_path = delta.old_file().path();
            let new_path = delta.new_file().path();
            let Some(path) = new_path.or(old_path) else {
                continue;
            };
            let relative = path.to_string_lossy().replace('\\', "/");
            if is_cache_path(&relative) || !relative.to_ascii_lowercase().ends_with(".md") {
                continue;
            }
            let before = self.delta_content(delta.old_file().id(), old_path)?;
            let after = self.delta_content(delta.new_file().id(), new_path)?;
            let old_words = before.as_deref().map(count_words).transpose()?.unwrap_or(0);
            let new_words = after.as_deref().map(count_words).transpose()?.unwrap_or(0);
            result.push(FileWordDiff {
                path: relative,
                added_words: new_words.saturating_sub(old_words),
                deleted_words: old_words.saturating_sub(new_words),
            });
        }
        result.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(result)
    }

    /// Prepare an exact snapshot of the manuscript without writing the Git index.
    pub fn preview_revision(&self) -> Result<RevisionPreview> {
        self.prepare_revision(None).map(|(preview, _)| preview)
    }

    /// Commit only if the manuscript and parent still match the preview.
    pub fn save_revision(&self, token: &str, message: &str) -> Result<Oid> {
        if message.trim().is_empty() {
            return Err(git2::Error::from_str("Describe what changed before saving.").into());
        }
        self.prepare_revision(Some((token, message.trim())))?
            .1
            .ok_or_else(|| git2::Error::from_str("No revision was created.").into())
    }

    fn prepare_revision(
        &self,
        save: Option<(&str, &str)>,
    ) -> Result<(RevisionPreview, Option<Oid>)> {
        // Use a private repository handle so cancelling a preview cannot leave
        // in-memory index changes in the caller's repository.
        let repo = Repository::open(&self.root)?;
        // add_path and write_tree normally persist objects even without a commit.
        // Keep preview objects in memory until this private handle is dropped.
        if save.is_none() {
            repo.odb()?.add_new_mempack_backend(1000)?;
        }
        if repo.state() != git2::RepositoryState::Clean || repo.head_detached()? {
            return Err(git2::Error::from_str(
                "Finish the current Git operation and switch to a branch first.",
            )
            .into());
        }
        let parent = match repo.head() {
            Ok(head) => Some(head.peel_to_commit()?),
            Err(e) if e.code() == git2::ErrorCode::UnbornBranch => None,
            Err(e) => return Err(e.into()),
        };
        let mut index = repo.index()?;
        if index.has_conflicts()
            || repo
                .diff_tree_to_index(
                    parent
                        .as_ref()
                        .map(|commit| commit.tree())
                        .transpose()?
                        .as_ref(),
                    Some(&index),
                    None,
                )?
                .deltas()
                .len()
                != 0
        {
            return Err(git2::Error::from_str(
                "Resolve conflicts or finish your staged Git changes first.",
            )
            .into());
        }
        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .include_ignored(false)
            .renames_index_to_workdir(false);
        let mut files = Vec::new();
        for entry in repo.statuses(Some(&mut options))?.iter() {
            let path = entry.path()?;
            let relative = Path::new(path);
            let markdown = relative
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
                && matches!(
                    path.rsplit_once('/'),
                    Some((
                        "Chapters"
                            | "StoryBible/Characters"
                            | "StoryBible/Places"
                            | "StoryBible/Items",
                        _
                    ))
                );
            if !markdown
                && !is_sheet_template(path)
                && !matches!(path, "book.yaml" | ".threadmark/config.json")
            {
                continue;
            }
            let flags = entry.status();
            let change = if flags.contains(Status::WT_DELETED) {
                index.remove_path(relative)?;
                "Removed"
            } else {
                let full = self.root.join(relative);
                if !full.is_file() || full.canonicalize()? != full {
                    continue;
                }
                index.add_path(relative)?;
                if flags.contains(Status::WT_NEW) {
                    "New"
                } else {
                    "Edited"
                }
            };
            files.push(RevisionFile {
                path: path.to_owned(),
                change: change.to_owned(),
            });
        }
        let tree_id = index.write_tree()?;
        let token = format!(
            "{}:{}",
            parent.as_ref().map_or(Oid::ZERO_SHA1, |c| c.id()),
            tree_id
        );
        let preview = RevisionPreview { token, files };
        let Some((expected, message)) = save else {
            return Ok((preview, None));
        };
        if preview.token != expected {
            return Err(git2::Error::from_str(
                "The vault changed. Refresh the list before saving.",
            )
            .into());
        }
        if preview.files.is_empty() || parent.as_ref().is_some_and(|c| c.tree_id() == tree_id) {
            return Err(git2::Error::from_str("No manuscript changes to save.").into());
        }
        let signature = repo
            .signature()
            .or_else(|_| git2::Signature::now("Threadmark Writer", "writer@threadmark.local"))?;
        let tree = repo.find_tree(tree_id)?;
        let parents: Vec<_> = parent.iter().collect();
        let id = repo.commit(
            Some("HEAD"),
            &signature,
            &signature,
            message,
            &tree,
            &parents,
        )?;
        index.write().map_err(|_| {
            git2::Error::from_str(
                "Revision saved, but Git could not update the index. Check Git status.",
            )
        })?;
        Ok((preview, Some(id)))
    }

    /// Stages vault changes and creates a snapshot commit, returning its object ID.
    pub fn snapshot(&self, message: &str) -> Result<Oid> {
        let span = tracing::info_span!("history.snapshot", vault = %self.root.display());
        let _entered = span.enter();
        tracing::info!("creating Git snapshot");
        let mut index = self.repository.index()?;
        index.add_all(["*"].iter(), IndexAddOption::DEFAULT, None)?;
        let dictionary = Path::new(".threadmark/dictionary.txt");
        if !self.root.join(".threadmark").is_symlink()
            && self
                .root
                .join(dictionary)
                .symlink_metadata()
                .is_ok_and(|m| m.is_file())
        {
            index.add_path(dictionary)?;
        }

        // A previously tracked cache must not leak into future snapshots.
        let cache_paths: Vec<PathBuf> = index
            .iter()
            .filter_map(|entry| {
                let path = String::from_utf8_lossy(&entry.path);
                is_cache_path(&path).then(|| PathBuf::from(path.as_ref()))
            })
            .collect();
        for path in cache_paths {
            index.remove_path(&path)?;
        }
        index.write()?;

        let tree_id = index.write_tree()?;
        let tree = self.repository.find_tree(tree_id)?;
        let signature = self.repository.signature()?;
        let parent = match self.repository.head() {
            Ok(head) => Some(head.peel_to_commit()?),
            Err(error) if error.code() == git2::ErrorCode::UnbornBranch => None,
            Err(error) if error.code() == git2::ErrorCode::NotFound => None,
            Err(error) => return Err(error.into()),
        };
        let parents: Vec<&git2::Commit<'_>> = parent.iter().collect();
        let oid = self.repository.commit(
            Some("HEAD"),
            &signature,
            &signature,
            message,
            &tree,
            &parents,
        )?;
        tracing::info!(commit = %oid, "Git snapshot created");
        Ok(oid)
    }

    fn delta_content(&self, oid: Oid, path: Option<&Path>) -> Result<Option<String>> {
        if !oid.is_zero() {
            let blob = self.repository.find_blob(oid)?;
            return Ok(Some(String::from_utf8_lossy(blob.content()).into_owned()));
        }
        let Some(path) = path else { return Ok(None) };
        let full_path = self.root.join(path);
        match std::fs::read_to_string(full_path) {
            Ok(content) => Ok(Some(content)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }
}

fn is_sheet_template(path: &str) -> bool {
    matches!(
        path,
        ".threadmark/templates/person.md"
            | ".threadmark/templates/place.md"
            | ".threadmark/templates/object.md"
    )
}

fn is_cache_path(path: &str) -> bool {
    path == ".threadmark"
        || (path.starts_with(".threadmark/")
            && !is_sheet_template(path)
            && !matches!(
                path,
                ".threadmark/dictionary.txt" | ".threadmark/config.json"
            ))
}
