use super::{revision_path, GitStore, Result, RevisionFile};
use git2::{Commit, Delta, Diff, Error, Oid, Tag};
use std::collections::HashMap;

/// One first-parent revision in the vault timeline.
#[derive(serde::Serialize)]
pub struct TimelineEntry {
    /// Full commit ID.
    pub id: String,
    /// First line of the message.
    pub summary: String,
    /// Remaining commit message.
    pub note: String,
    /// Commit time in seconds since the Unix epoch.
    pub time: i64,
    /// Local tags pointing to this commit.
    pub tags: Vec<String>,
    /// Manuscript files changed relative to the first parent.
    pub files: Vec<RevisionFile>,
}

impl GitStore {
    pub(super) fn checked_commit(&self, revision: &str) -> Result<Commit<'_>> {
        let id = Oid::from_str(revision)?;
        let head = self.repository.head()?.peel_to_commit()?.id();
        if head != id && !self.repository.graph_descendant_of(head, id)? {
            return Err(Error::from_str("Revision is outside current history").into());
        }
        Ok(self.repository.find_commit(id)?)
    }

    fn milestones(&self) -> Result<HashMap<Oid, Vec<String>>> {
        let mut tags = HashMap::<Oid, Vec<String>>::new();
        for reference in self.repository.references_glob("refs/tags/*")? {
            let reference = reference?;
            let Ok(commit) = reference.peel_to_commit() else {
                continue;
            };
            let name = reference.shorthand()?;
            let label = if name.starts_with("milestone/") {
                reference.peel_to_tag().ok().and_then(|tag| {
                    tag.message()
                        .ok()
                        .flatten()?
                        .lines()
                        .next()
                        .map(str::to_owned)
                })
            } else {
                None
            };
            tags.entry(commit.id())
                .or_default()
                .push(label.unwrap_or_else(|| name.to_owned()));
        }
        Ok(tags)
    }

    /// Attach a local annotated tag without moving any existing ref.
    pub fn mark_milestone(&self, revision: &str, name: &str) -> Result<()> {
        let commit = self.checked_commit(revision)?;
        let name = name.trim();
        let key = format!(
            "milestone/{}",
            name.split_whitespace().collect::<Vec<_>>().join("-")
        );
        if name.is_empty() || name.chars().any(char::is_control) || !Tag::is_valid_name(&key) {
            return Err(Error::from_str("Choose a milestone name valid for Git tags.").into());
        }
        if self
            .milestones()?
            .values()
            .flatten()
            .any(|label| label == name)
        {
            return Err(Error::from_str("That milestone already exists.").into());
        }
        let signature = self
            .repository
            .signature()
            .or_else(|_| git2::Signature::now("Threadmark Writer", "writer@threadmark.local"))?;
        self.repository
            .tag(&key, commit.as_object(), &signature, name, false)?;
        Ok(())
    }

    fn revision_diff(&self, commit: &Commit<'_>) -> Result<Diff<'_>> {
        let parent = if commit.parent_count() > 0 {
            Some(commit.parent(0)?.tree()?)
        } else {
            None
        };
        Ok(self
            .repository
            .diff_tree_to_tree(parent.as_ref(), Some(&commit.tree()?), None)?)
    }

    /// Return up to 30 matching revisions after the supplied cursor.
    pub fn timeline(
        &self,
        after: Option<&str>,
        path: Option<&str>,
        tagged: bool,
    ) -> Result<Vec<TimelineEntry>> {
        let mut rows = Vec::new();
        let mut walk = self.repository.revwalk()?;
        if let Some(id) = after {
            let cursor = self.checked_commit(id)?;
            if cursor.parent_count() == 0 {
                return Ok(rows);
            }
            walk.push(cursor.parent_id(0)?)?;
        } else {
            if matches!(self.repository.head(), Err(e) if e.code()==git2::ErrorCode::UnbornBranch) {
                return Ok(rows);
            }
            walk.push_head()?;
        }
        walk.simplify_first_parent()?;
        let mut labels = self.milestones()?;
        for id in walk {
            let id = id?;
            let tags = labels.remove(&id).unwrap_or_default();
            if tagged && tags.is_empty() {
                continue;
            }
            let commit = self.repository.find_commit(id)?;
            let mut files = Vec::new();
            for delta in self.revision_diff(&commit)?.deltas() {
                let Some(file) = delta.new_file().path().and_then(|p| p.to_str()) else {
                    continue;
                };
                if !revision_path(file) {
                    continue;
                }
                let change = match delta.status() {
                    Delta::Added => "New",
                    Delta::Deleted => "Removed",
                    _ => "Edited",
                };
                files.push(RevisionFile {
                    path: file.to_owned(),
                    change: change.to_owned(),
                });
            }
            if path.is_some_and(|p| !files.iter().any(|f| f.path == p && f.change != "Removed")) {
                continue;
            }
            let mut lines = commit.message()?.lines();
            rows.push(TimelineEntry {
                id: id.to_string(),
                summary: lines.next().unwrap_or_default().to_owned(),
                note: lines.collect::<Vec<_>>().join("\n").trim().to_owned(),
                time: commit.time().seconds(),
                tags,
                files,
            });
            if rows.len() == 30 {
                break;
            }
        }
        Ok(rows)
    }

    /// Read a unified patch directly from Git objects.
    pub fn revision_patch(&self, revision: &str, path: &str) -> Result<String> {
        let commit = self.checked_commit(revision)?;
        let diff = self.revision_diff(&commit)?;
        for (index, delta) in diff.deltas().enumerate() {
            if revision_path(path) && delta.new_file().path() == Some(std::path::Path::new(path)) {
                let mut patch = git2::Patch::from_diff(&diff, index)?
                    .ok_or_else(|| Error::from_str("Cannot preview binary content."))?;
                return Ok(String::from_utf8_lossy(&patch.to_buf()?).into_owned());
            }
        }
        Err(Error::from_str("File is outside this revision.").into())
    }
}

impl GitStore {
    /// List revision candidates without writing an index or constructing a tree.
    pub fn revision_status(&self) -> Result<Vec<RevisionFile>> {
        use git2::{Status, StatusOptions};
        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .include_ignored(false)
            .renames_index_to_workdir(false);
        let mut files = Vec::new();
        for entry in self.repository.statuses(Some(&mut options))?.iter() {
            let path = entry.path()?;
            if !revision_path(path) {
                continue;
            }
            let flags = entry.status();
            let change = if flags.intersects(Status::WT_DELETED | Status::INDEX_DELETED) {
                "Removed"
            } else {
                let full = self.root.join(path);
                if !full.is_file() || full.canonicalize()? != full {
                    continue;
                }
                if flags.intersects(Status::WT_NEW | Status::INDEX_NEW) {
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
        Ok(files)
    }
}
