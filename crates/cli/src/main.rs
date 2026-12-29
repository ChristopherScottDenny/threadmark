//! Threadmark CLI — Command-line interface for the Threadmark story writing system.

use std::{
    ffi::OsString,
    fs,
    io::{self, IsTerminal, Read, Write},
    path::Path,
    process::ExitCode,
};
use tracing_appender::{
    non_blocking::WorkerGuard,
    rolling::{RollingFileAppender, Rotation},
};
use tracing_subscriber::EnvFilter;

const HELP: &str = "\
Usage: threadmark init <path> [--with-example-chapter]
       threadmark stats [--json] [<file>|-]
       threadmark logs
       threadmark goal <show|set|clear> <vault> [options]
       threadmark index <rebuild|status> <vault> [--json]
       threadmark history <status|diff|snapshot> [--vault <path>] [-m <message>]
       threadmark ner <markdown-file> [--json]

Rebuild or inspect the disposable cache (.threadmark/index.sqlite). Rebuilding
only reads Markdown; correction conflicts and unparsable documents are reported
and exit with code 3 after the cache is written.

Initialize a vault (Chapters, StoryBible, .threadmark cache, .gitignore) at <path>.
Existing files are preserved.

Inspect one Markdown document. Use - for stdin, or omit the file when piping
input to stdin. Use -- before a file name that starts with a dash.

Options:
  --json    Print a JSON object instead of human-readable statistics
  -h, --help    Show this help

Output keys: words, wikilinks, unique_wikilinks, has_frontmatter
Exit codes: 0 success, 1 I/O or parse error, 2 invalid usage, 3 index written with problems";

const GOAL_HELP: &str = "\
Usage: threadmark goal show <vault> [--chapter <file>] [--json]
       threadmark goal set <vault> [--chapter <file>] [--words <count>] [--minutes <minutes> | --seconds <seconds>] [--wpm <rate>]
       threadmark goal clear <vault> [--chapter <file>] [--words] [--time] [--wpm]

Chapter names are relative to Chapters/. Reading speed is vault-wide and defaults
to 240 words per minute. Times are rounded to the nearest second. Clear without
field options removes all goals (and the reading speed override for a vault).";

fn main() -> ExitCode {
    let _log_guard = init_logging();
    let command = std::env::args_os()
        .nth(1)
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_else(|| "version".into());
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err((code, message)) => {
            tracing::error!(command = %command, exit_code = code, error = %message, "command failed");
            eprintln!("threadmark: {message}");
            ExitCode::from(code)
        }
    }
}

fn init_logging() -> Option<WorkerGuard> {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let Some(log_dir) = log_dir() else {
        let _ = tracing_subscriber::fmt().with_env_filter(filter).try_init();
        return None;
    };
    let appender = match RollingFileAppender::builder()
        .rotation(Rotation::DAILY)
        .max_log_files(7)
        .filename_prefix("threadmark")
        .build(&log_dir)
    {
        Ok(appender) => appender,
        Err(error) => {
            let _ = tracing_subscriber::fmt().with_env_filter(filter).try_init();
            eprintln!(
                "threadmark: cannot open log files in {}: {error}",
                log_dir.display()
            );
            return None;
        }
    };
    let (writer, guard) = tracing_appender::non_blocking(appender);
    if tracing_subscriber::fmt()
        .json()
        .with_env_filter(filter)
        .with_writer(writer)
        .try_init()
        .is_err()
    {
        return None;
    }
    Some(guard)
}

fn log_dir() -> Option<std::path::PathBuf> {
    use std::path::PathBuf;

    #[cfg(target_os = "macos")]
    let preferred = std::env::var_os("HOME")
        .map(PathBuf::from)
        .map(|home| home.join("Library/Logs/Threadmark"));
    #[cfg(target_os = "windows")]
    let preferred = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .map(|local| local.join("Threadmark/Logs"));
    #[cfg(all(unix, not(target_os = "macos")))]
    let preferred = std::env::var_os("XDG_STATE_HOME")
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("HOME")
                .map(PathBuf::from)
                .map(|home| home.join(".local/state"))
        })
        .map(|state| state.join("threadmark/logs"));
    #[cfg(not(any(unix, target_os = "windows")))]
    let preferred: Option<PathBuf> = None;

    preferred
        .filter(|path| fs::create_dir_all(path).is_ok())
        .or_else(|| {
            let path = std::env::temp_dir().join("threadmark").join("logs");
            fs::create_dir_all(&path).ok().map(|()| path)
        })
}

fn run() -> Result<(), (u8, String)> {
    let mut args = std::env::args_os().skip(1);
    let command = args.next();
    tracing::debug!(command = ?command, "dispatching CLI command");
    match command {
        None => print_output(&format!("Threadmark CLI v{}", threadmark_core::version())),
        Some(command) if command == "--help" || command == "-h" => {
            if args.next().is_some() {
                return Err((2, "unexpected argument after --help".into()));
            }
            print_output(HELP)
        }
        Some(command) if command == "stats" => stats(args),
        Some(command) if command == "goal" => goal(args),
        Some(command) if command == "init" => init(args),
        Some(command) if command == "index" => index(args),
        Some(command) if command == "history" => history(args),
        Some(command) if command == "ner" => ner(args),
        Some(command) if command == "logs" => {
            if args.next().is_some() {
                return Err((2, "logs does not accept arguments".into()));
            }
            match log_dir() {
                Some(path) => print_output(&path.display().to_string()),
                None => Err((1, "cannot determine the application log directory".into())),
            }
        }
        Some(command) => Err((2, format!("unknown command {:?}; use --help", command))),
    }
}

fn ner(mut args: impl Iterator<Item = OsString>) -> Result<(), (u8, String)> {
    use threadmark_core::{
        extractor::{DictionaryExtractor, EntityExtractor},
        settings::{EntityExtractionBackend, Settings},
    };

    let Some(first) = args.next() else {
        return Err((2, "usage: threadmark ner <markdown-file> [--json]".into()));
    };
    if first == "--help" || first == "-h" {
        return print_output("Usage: threadmark ner <markdown-file> [--json]\n\nExtracts entities from the Markdown body using the backend in the user settings file.");
    }
    let path = Path::new(&first);
    let mut json = false;
    for argument in args {
        if argument == "--json" && !json {
            json = true;
        } else {
            return Err((2, format!("unexpected NER argument {argument:?}")));
        }
    }
    let markdown = fs::read_to_string(path)
        .map_err(|error| (1, format!("cannot read {}: {error}", path.display())))?;
    let body = threadmark_core::parser::parse_markdown(&markdown).body;
    let settings =
        Settings::load_default().map_err(|error| (1, format!("cannot load settings: {error}")))?;
    let mentions = match settings.entity_extraction.backend {
        EntityExtractionBackend::Dictionary => DictionaryExtractor
            .extract(&body, &[])
            .map_err(|error| (1, format!("entity extraction failed: {error}")))?,
        EntityExtractionBackend::Gliner => {
            #[cfg(feature = "gline-ner")]
            {
                let extractor =
                    threadmark_core::ner::GlinerNer::from_settings(&settings.entity_extraction)
                        .map_err(|error| (1, format!("cannot load NER model: {error}")))?;
                extractor
                    .extract_with_labels(
                        &body,
                        &settings.entity_extraction.labels,
                        settings.entity_extraction.minimum_confidence,
                    )
                    .map_err(|error| (1, format!("NER inference failed: {error}")))?
            }
            #[cfg(not(feature = "gline-ner"))]
            {
                return Err((
                    1,
                    "settings select the gliner backend, but this build has no gline-ner feature"
                        .into(),
                ));
            }
        }
    };
    if json {
        let output =
            serde_json::to_string_pretty(&mentions).map_err(|error| (1, error.to_string()))?;
        print_output(&output)
    } else {
        let output = mentions
            .iter()
            .map(|mention| {
                let confidence = mention
                    .confidence
                    .map(|value| format!("\t{value:.3}"))
                    .unwrap_or_default();
                format!(
                    "{}\t{}\t{}..{}{}",
                    mention.entity_type.as_str(),
                    mention.text,
                    mention.byte_start,
                    mention.byte_end,
                    confidence
                )
            })
            .collect::<Vec<_>>()
            .join("\n");
        print_output(&output)
    }
}

fn init(mut args: impl Iterator<Item = OsString>) -> Result<(), (u8, String)> {
    let Some(path) = args.next() else {
        return Err((2, "init requires a vault path".into()));
    };
    if path == "--help" || path == "-h" {
        return print_output(HELP);
    }
    if path.to_str().is_some_and(|p| p.starts_with('-')) && path != "-" {
        return Err((2, format!("unknown option {path:?}")));
    }
    let with_example_chapter = match args.next() {
        None => false,
        Some(flag) if flag == "--with-example-chapter" => true,
        Some(other) => return Err((2, format!("unexpected argument {other:?}"))),
    };
    if args.next().is_some() {
        return Err((2, "unexpected extra argument".into()));
    }
    let vault = if with_example_chapter {
        threadmark_core::Vault::init_with_example_chapter(&path)
    } else {
        threadmark_core::Vault::init(&path)
    }
    .map_err(|error| (1, format!("cannot initialize vault: {error}")))?;
    print_output(&vault.root().display().to_string())
}

fn history(mut args: impl Iterator<Item = OsString>) -> Result<(), (u8, String)> {
    use threadmark_core::git_store::{FileChangeKind, GitStore};

    let Some(action) = args.next().and_then(|value| value.into_string().ok()) else {
        return Err((
            2,
            "usage: threadmark history <status|diff|snapshot> [--vault <path>] [-m <message>]"
                .into(),
        ));
    };
    if action == "--help" || action == "-h" {
        return print_output(
            "Usage: threadmark history <status|diff|snapshot> [--vault <path>] [-m <message>]",
        );
    }
    if !matches!(action.as_str(), "status" | "diff" | "snapshot") {
        return Err((2, format!("unknown history action {action:?}")));
    }

    let mut root = std::env::current_dir().map_err(|error| (1, error.to_string()))?;
    let mut message = None;
    let mut saw_vault = false;
    while let Some(argument) = args.next() {
        if argument == "--vault" {
            if saw_vault {
                return Err((2, "duplicate --vault".into()));
            }
            root = args
                .next()
                .map(std::path::PathBuf::from)
                .ok_or_else(|| (2, "--vault requires a path".into()))?;
            saw_vault = true;
        } else if argument == "-m" || argument == "--message" {
            if message.is_some() {
                return Err((2, "duplicate -m/--message".into()));
            }
            message = Some(
                args.next()
                    .ok_or_else(|| (2, "-m/--message requires a message".into()))?,
            );
        } else {
            return Err((2, format!("unexpected history option {argument:?}")));
        }
    }
    if message.is_some() && action != "snapshot" {
        return Err((2, "-m/--message is only valid with history snapshot".into()));
    }

    let store =
        GitStore::open(&root).map_err(|error| (1, format!("cannot open history: {error}")))?;
    match action.as_str() {
        "status" => {
            let files = store
                .status()
                .map_err(|error| (1, format!("cannot read history status: {error}")))?;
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
        "diff" => {
            let diffs = store
                .word_diffs()
                .map_err(|error| (1, format!("cannot read history diff: {error}")))?;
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
        "snapshot" => {
            let message = message
                .and_then(|value| value.into_string().ok())
                .ok_or_else(|| (2, "snapshot requires -m/--message <message>".into()))?;
            if store
                .status()
                .map_err(|error| (1, format!("cannot read history status: {error}")))?
                .is_empty()
            {
                return Err((2, "no changes to snapshot".into()));
            }
            let commit = store
                .snapshot(&message)
                .map_err(|error| (1, format!("cannot create snapshot: {error}")))?;
            print_output(&format!("Created snapshot {commit}"))
        }
        _ => unreachable!("history action validated above"),
    }
}

fn index(mut args: impl Iterator<Item = OsString>) -> Result<(), (u8, String)> {
    use threadmark_core::index::{self, CacheStatus};

    let action = args.next().and_then(|a| a.into_string().ok());
    let (Some(action), Some(vault)) = (action, args.next()) else {
        return Err((
            2,
            "usage: threadmark index <rebuild|status> <vault> [--json]".into(),
        ));
    };
    let json = match args.next() {
        None => false,
        Some(flag) if flag == "--json" => true,
        Some(other) => return Err((2, format!("unexpected argument {other:?}"))),
    };
    if args.next().is_some() {
        return Err((2, "unexpected extra argument".into()));
    }
    match action.as_str() {
        "rebuild" => {
            let report = index::rebuild(&vault)
                .map_err(|error| (1, format!("cannot rebuild index: {error}")))?;
            let problems = !report.conflicts.is_empty() || !report.document_errors.is_empty();
            let out = if json {
                serde_json::to_string_pretty(&report).map_err(|e| (1, e.to_string()))?
            } else {
                let mut lines = vec![format!(
                    "indexed {} documents, {} entities, {} links",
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
                return Err((
                    3,
                    "index written with entity-resolution or parse problems".into(),
                ));
            }
            print_output(&out)
        }
        "status" => {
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
        _ => Err((2, format!("unknown index action {action:?}"))),
    }
}

fn goal(args: impl Iterator<Item = OsString>) -> Result<(), (u8, String)> {
    use threadmark_core::goals::{self, GoalClear, GoalUpdate, Progress};

    fn number(value: OsString, name: &str) -> Result<f64, (u8, String)> {
        let n = value
            .to_str()
            .and_then(|v| v.parse::<f64>().ok())
            .filter(|n| n.is_finite() && *n > 0.0)
            .ok_or_else(|| (2, format!("{name} must be a positive number")))?;
        Ok(n)
    }

    fn integer(value: OsString, name: &str) -> Result<u64, (u8, String)> {
        value
            .to_str()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|n| *n > 0 && *n <= i64::MAX as u64)
            .ok_or_else(|| (2, format!("{name} must be a positive integer")))
    }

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

    let mut args = args.peekable();
    let Some(action) = args.next() else {
        return Err((2, "expected goal action; use goal --help".into()));
    };
    if action == "--help" || action == "-h" {
        return print_output(GOAL_HELP);
    }
    if action != "show" && action != "set" && action != "clear" {
        return Err((2, "expected goal show, set, or clear".into()));
    }
    let mut root = None;
    let mut chapter = None;
    let mut json = false;
    let mut update = GoalUpdate::default();
    let mut clear = GoalClear::default();
    while let Some(arg) = args.next() {
        if arg == "--help" || arg == "-h" {
            return print_output(GOAL_HELP);
        }
        if arg == "--chapter" {
            if chapter.is_some() {
                return Err((2, "duplicate --chapter".into()));
            }
            chapter = Some(
                args.next()
                    .ok_or_else(|| (2, "--chapter requires a file".into()))?,
            );
        } else if arg == "--json" && action == "show" && !json {
            json = true;
        } else if arg == "--words" && action == "set" && update.words.is_none() {
            update.words = Some(integer(
                args.next()
                    .ok_or_else(|| (2, "--words requires a value".into()))?,
                "words",
            )?);
        } else if (arg == "--seconds" || arg == "--minutes")
            && action == "set"
            && update.seconds.is_none()
        {
            let value = args
                .next()
                .ok_or_else(|| (2, "reading time requires a value".into()))?;
            update.seconds = Some(if arg == "--seconds" {
                integer(value, "seconds")?
            } else {
                let seconds = (number(value, "minutes")? * 60.0).round();
                if seconds < 1.0 || seconds >= i64::MAX as f64 {
                    return Err((
                        2,
                        "minutes must represent a positive number of seconds".into(),
                    ));
                }
                seconds as u64
            });
        } else if arg == "--wpm" && action == "set" && update.wpm.is_none() {
            update.wpm = Some(number(
                args.next()
                    .ok_or_else(|| (2, "--wpm requires a value".into()))?,
                "wpm",
            )?);
        } else if arg == "--words" && action == "clear" && !clear.words {
            clear.words = true;
        } else if arg == "--time" && action == "clear" && !clear.seconds {
            clear.seconds = true;
        } else if arg == "--wpm" && action == "clear" && !clear.wpm {
            clear.wpm = true;
        } else if arg.to_string_lossy().starts_with('-') {
            return Err((
                2,
                format!("invalid or duplicate option {:?}; use goal --help", arg),
            ));
        } else if root.replace(arg).is_some() {
            return Err((2, "expected one vault path".into()));
        }
    }
    let root = root.ok_or_else(|| (2, "expected a vault path".into()))?;
    let root = Path::new(&root);
    let chapter = chapter.as_deref().map(Path::new);
    if action == "show" {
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
    } else {
        if action == "set"
            && update.words.is_none()
            && update.seconds.is_none()
            && update.wpm.is_none()
        {
            return Err((
                2,
                "set requires --words, --minutes, --seconds, or --wpm".into(),
            ));
        }
        if action == "clear" && !clear.words && !clear.seconds && !clear.wpm {
            clear.words = true;
            clear.seconds = true;
            clear.wpm = chapter.is_none();
        }
        goals::change(root, chapter, update, clear).map_err(|e| (1, e.to_string()))
    }
}

fn stats(args: impl Iterator<Item = OsString>) -> Result<(), (u8, String)> {
    let mut json = false;
    let mut help = false;
    let mut path = None;
    let mut options = true;
    for arg in args {
        if options && arg == "--" {
            options = false;
        } else if options && (arg == "--help" || arg == "-h") {
            help = true;
        } else if options && arg == "--json" && !json {
            json = true;
        } else if options && arg != "-" && arg.to_string_lossy().starts_with('-') {
            return Err((2, format!("unknown option {:?}; use --help", arg)));
        } else if path.replace(arg).is_some() {
            return Err((2, "expected at most one input file; use --help".into()));
        }
    }

    if help {
        return print_output(HELP);
    }

    let content = match path {
        Some(path) if path != "-" => fs::read_to_string(&path).map_err(|error| {
            (
                1,
                format!("cannot read {}: {error}", Path::new(&path).display()),
            )
        })?,
        Some(_) => read_stdin()?,
        None if !io::stdin().is_terminal() => read_stdin()?,
        None => return Err((2, "expected a file or piped stdin; use --help".into())),
    };
    let result = threadmark_core::parser::document_stats(&content)
        .map_err(|error| (1, error.to_string()))?;
    if json {
        let output = serde_json::to_string(&result)
            .map_err(|error| (1, format!("cannot serialize statistics: {error}")))?;
        print_output(&output)?;
    } else {
        print_output(&format!(
            "words: {}\nwikilinks: {}\nunique_wikilinks: {}\nhas_frontmatter: {}",
            result.words, result.wikilinks, result.unique_wikilinks, result.has_frontmatter
        ))?;
    }
    Ok(())
}

fn print_output(output: &str) -> Result<(), (u8, String)> {
    let stdout = io::stdout();
    let mut stdout = stdout.lock();
    writeln!(stdout, "{output}")
        .and_then(|()| stdout.flush())
        .map_err(|error| (1, format!("cannot write stdout: {error}")))
}

fn read_stdin() -> Result<String, (u8, String)> {
    let mut content = String::new();
    io::stdin()
        .read_to_string(&mut content)
        .map_err(|error| (1, format!("cannot read stdin: {error}")))?;
    Ok(content)
}
