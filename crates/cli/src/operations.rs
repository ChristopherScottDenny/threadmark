use super::{
    args::{Goal, History, Index, Target},
    automation::discover,
    fail, print_output, report, ResultCli,
};
use serde_json::json;
use std::path::{Path, PathBuf};
use threadmark_core::{
    git_store::{FileChangeKind, GitStore},
    goals::{self, GoalClear, GoalUpdate, Progress},
    index::{self, CacheStatus, RebuildReport},
};

pub fn history(vault: Option<PathBuf>, json: bool, action: History) -> ResultCli {
    let root = match vault {
        Some(v) => v,
        None => discover().or_else(|_| std::env::current_dir().map_err(fail))?,
    };
    let store = if matches!(action, History::Snapshot { dry_run: true, .. }) {
        GitStore::open_existing(&root)
    } else {
        GitStore::open(&root)
    }
    .map_err(fail)?;
    match action {
        History::Status => {
            let files = store
                .status()
                .map_err(|error| (1, format!("cannot read history status: {error}")))?;
            if json {
                return report(&json!({"files":files}));
            }
            if files.is_empty() {
                return print_output("No changes");
            }
            let lines = files
                .into_iter()
                .map(|file| {
                    let kind = match file.kind {
                        FileChangeKind::Added => "Added",
                        FileChangeKind::Modified => "Modified",
                        FileChangeKind::Deleted => "Deleted",
                        FileChangeKind::Renamed => "Renamed",
                        FileChangeKind::TypeChanged => "Type changed",
                        FileChangeKind::Conflicted => "Conflicted",
                    };
                    format!("{kind}\t{}", file.path)
                })
                .collect::<Vec<_>>()
                .join("\n");
            print_output(&lines)
        }
        History::Diff => {
            let diffs = store
                .word_diffs()
                .map_err(|error| (1, format!("cannot read history diff: {error}")))?;
            if json {
                return report(&json!({"diffs":diffs}));
            }
            if diffs.is_empty() {
                return print_output("No Markdown word-count changes");
            }
            let lines = diffs
                .into_iter()
                .map(|diff| {
                    format!(
                        "+{} -{} words\t{}",
                        diff.added_words, diff.deleted_words, diff.path
                    )
                })
                .collect::<Vec<_>>()
                .join("\n");
            print_output(&lines)
        }
        History::Snapshot { message, dry_run } => {
            let files = store
                .status()
                .map_err(|error| (1, format!("cannot read history status: {error}")))?;
            if files.is_empty() {
                return Err((2, "no changes to snapshot".into()));
            }
            if dry_run {
                return if json {
                    report(&json!({"dry_run":true,"files":files}))
                } else {
                    print_output(&format!(
                        "Would snapshot {} changes\n{}",
                        files.len(),
                        files
                            .iter()
                            .map(|f| f.path.as_str())
                            .collect::<Vec<_>>()
                            .join("\n")
                    ))
                };
            }
            let commit = store
                .snapshot(&message)
                .map_err(|error| (1, format!("cannot create snapshot: {error}")))?;
            if json {
                return report(&json!({"dry_run":false,"commit":commit.to_string()}));
            }
            print_output(&format!("Created snapshot {commit}"))
        }
    }
}

pub fn validate(target: Target) -> ResultCli {
    let root = target.root()?;
    let mut result = index::validate(&root).map_err(fail)?;
    if result.document_errors.is_empty() {
        result.document_errors.extend(super::plot::validate(&root)?);
    }
    findings(result, target.json, "checked")
}
fn findings(report: RebuildReport, json: bool, verb: &str) -> ResultCli {
    let problems = !report.conflicts.is_empty() || !report.document_errors.is_empty();
    let out = if json {
        serde_json::to_string_pretty(&report).map_err(|e| (1, e.to_string()))?
    } else {
        let mut lines = vec![format!(
            "{verb} {} documents, {} entities, {} links",
            report.documents, report.entities, report.links
        )];
        for conflict in &report.conflicts {
            let sources: Vec<_> = conflict
                .claims
                .iter()
                .map(|claim| format!("{}={:?}", claim.path, claim.value))
                .collect();
            lines.push(format!(
                "conflict: {} {}: {}",
                conflict.entity,
                conflict.field.as_str(),
                sources.join(", ")
            ));
        }
        for error in &report.document_errors {
            lines.push(format!("parse error: {}: {}", error.path, error.message));
        }
        lines.join("\n")
    };
    if problems {
        print_output(&out)?;
        return Err((3, "Entity-resolution or parse problems".into()));
    }
    print_output(&out)
}

pub fn index(action: Index) -> ResultCli {
    let (target, rebuild) = match action {
        Index::Status(t) => (t, None),
        Index::Rebuild { target, dry_run } => (target, Some(dry_run)),
    };
    let vault = match target.vault {
        Some(v) => v,
        None => discover()?,
    };
    let json = target.json;
    match rebuild {
        Some(dry_run) => {
            let result = if dry_run {
                index::preview(&vault)
            } else {
                index::rebuild(&vault)
            }
            .map_err(fail)?;
            findings(
                result,
                json,
                if dry_run { "would index" } else { "indexed" },
            )
        }
        None => {
            let status = index::status(&vault)
                .map_err(|error| (1, format!("cannot read index status: {error}")))?;
            let (state, detail) = match &status {
                CacheStatus::Missing => ("missing", String::new()),
                CacheStatus::Empty => ("empty", String::new()),
                CacheStatus::Corrupt(reason) => ("corrupt", reason.clone()),
                CacheStatus::Incompatible(reason) => ("incompatible", reason.clone()),
                CacheStatus::Valid(meta) => (
                    "valid",
                    format!(
                        "schema {}, indexer {}, last rebuild {}",
                        meta.schema_version, meta.indexer_version, meta.last_rebuild_unix
                    ),
                ),
            };
            if json {
                print_output(&serde_json::json!({ "state": state, "detail": detail }).to_string())
            } else if detail.is_empty() {
                print_output(state)
            } else {
                print_output(&format!("{state}: {detail}"))
            }
        }
    }
}

pub fn goal(action: Goal) -> ResultCli {
    let (target, update, clear, dry_run) = match action {
        Goal::Show(t) => return show(&t.target.root()?, t.chapter.as_deref(), t.target.json),
        Goal::Set {
            target,
            words,
            minutes,
            seconds,
            wpm,
            dry_run,
        } => {
            let seconds = if let Some(m) = minutes {
                let n = (m * 60.).round();
                if !(1.0..i64::MAX as f64).contains(&n) {
                    return Err((2, "Invalid minutes".into()));
                }
                Some(n as u64)
            } else {
                seconds
            };
            if words.is_none() && seconds.is_none() && wpm.is_none() {
                return Err((2, "Provide a goal or reading speed".into()));
            }
            if [words, seconds]
                .into_iter()
                .flatten()
                .any(|n| n == 0 || n > i64::MAX as u64)
                || wpm.is_some_and(|n| !n.is_finite() || n <= 0.)
            {
                return Err((2, "Expected positive goal values".into()));
            }
            (
                target,
                GoalUpdate {
                    words,
                    seconds,
                    wpm,
                },
                GoalClear::default(),
                dry_run,
            )
        }
        Goal::Clear {
            target,
            words,
            time,
            wpm,
            dry_run,
        } => {
            let all = !words && !time && !wpm;
            let clear = GoalClear {
                words: words || all,
                seconds: time || all,
                wpm: wpm || (all && target.chapter.is_none()),
            };
            (target, GoalUpdate::default(), clear, dry_run)
        }
    };
    let root = target.target.root()?;
    goals::plan_change(&root, target.chapter.as_deref(), update, clear, dry_run).map_err(fail)?;
    if target.target.json {
        report(
            &json!({"vault":root.to_string_lossy(),"chapter":target.chapter.as_ref().map(|p|p.to_string_lossy()),"dry_run":dry_run}),
        )
    } else if dry_run {
        print_output("Goal change validated. No files written.")
    } else {
        Ok(())
    }
}

fn show(root: &Path, chapter: Option<&Path>, json: bool) -> ResultCli {
    fn human(label: &str, p: &Progress) -> String {
        fn measure(name: &str, goal: &Option<goals::Measure>) -> String {
            match goal {
                None => format!("{name}: no goal set"),
                Some(g) => {
                    let difference = if g.over > 0 {
                        format!("over by {}", g.over)
                    } else {
                        format!("remaining {}", g.remaining)
                    };
                    format!(
                        "{name}: {} / {} ({:.2}%, {difference})",
                        g.current, g.target, g.percent
                    )
                }
            }
        }
        format!(
            "{label}\n  words: {}\n  reading time: {} seconds\n  {}\n  {}",
            p.words,
            p.reading_seconds,
            measure("word goal", &p.word_goal),
            measure("reading goal (seconds)", &p.reading_goal)
        )
    }

    let report = goals::report(root).map_err(|e| (1, e.to_string()))?;
    if let Some(chapter) = chapter {
        let name = chapter.strip_prefix("Chapters").unwrap_or(chapter);
        let found = report
            .chapters
            .iter()
            .find(|c| Path::new(&c.path).strip_prefix("Chapters").ok() == Some(name))
            .ok_or_else(|| (1, format!("chapter not found: {}", chapter.display())))?;
        if json {
            print_output(&serde_json::json!({"wpm": report.wpm, "chapter": found}).to_string())
        } else {
            print_output(&format!(
                "reading speed: {} wpm\n{}",
                report.wpm,
                human(&found.path, &found.progress)
            ))
        }
    } else if json {
        print_output(&serde_json::to_string(&report).map_err(|e| (1, e.to_string()))?)
    } else {
        let mut output = format!(
            "reading speed: {} wpm\n{}",
            report.wpm,
            human("vault", &report.vault)
        );
        for chapter in &report.chapters {
            output.push_str(&format!("\n{}", human(&chapter.path, &chapter.progress)));
        }
        print_output(&output)
    }
}
