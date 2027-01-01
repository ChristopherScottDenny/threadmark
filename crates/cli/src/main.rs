//! Threadmark CLI — Command-line interface for the Threadmark story writing system.

use std::{
    fs,
    io::{self, IsTerminal, Read, Write},
    path::{Path, PathBuf},
    process::ExitCode,
};
use tracing_appender::{
    non_blocking::WorkerGuard,
    rolling::{RollingFileAppender, Rotation},
};
use tracing_subscriber::EnvFilter;

mod args;
mod automation;
mod operations;
mod plot;
use args::{Cli, Command, Target};
use clap::{CommandFactory, Parser};
use serde_json::json;
type ResultCli<T = ()> = Result<T, (u8, String)>;
fn fail(e: impl std::fmt::Display) -> (u8, String) {
    (1, e.to_string())
}
fn report(value: &impl serde::Serialize) -> ResultCli {
    print_output(&serde_json::to_string(value).map_err(fail)?)
}
fn main() -> ExitCode {
    let logging = init_logging();
    let command = std::env::args_os()
        .nth(1)
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_else(|| "version".into());
    match run(logging.as_ref().map(|(dir, _)| dir.as_path())) {
        Ok(()) => ExitCode::SUCCESS,
        Err((code, message)) => {
            tracing::error!(command = %command, exit_code = code, "command failed");
            eprintln!("threadmark: {message}");
            ExitCode::from(code)
        }
    }
}

fn init_logging() -> Option<(PathBuf, WorkerGuard)> {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    // Logging must never contaminate machine-readable stdout.
    let fallback = std::env::temp_dir().join("threadmark").join("logs");
    let (dir, appender) = preferred_log_dir()
        .into_iter()
        .chain([fallback])
        .find_map(|path| {
            fs::create_dir_all(&path).ok()?;
            let appender = RollingFileAppender::builder()
                .rotation(Rotation::DAILY)
                .max_log_files(7)
                .filename_prefix("threadmark")
                .build(&path)
                .ok()?;
            Some((path, appender))
        })?;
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
    Some((dir, guard))
}

fn preferred_log_dir() -> Option<PathBuf> {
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
}

fn run(log_dir: Option<&Path>) -> ResultCli {
    let cli = match Cli::try_parse() {
        Ok(cli) => cli,
        Err(e) if !e.use_stderr() => return print_output(e.to_string().trim_end()),
        Err(e) => return Err((2, e.to_string())),
    };
    let Some(command) = cli.command else {
        return print_output(&format!("Threadmark CLI v{}", threadmark_core::version()));
    };
    match command {
        Command::Stats { file, json } => stats(file, json),
        Command::Ner { file, json } => ner(&file, json),
        Command::Logs { json } => {
            let path = log_dir.ok_or_else(|| fail("cannot determine log directory"))?;
            if json {
                report(&json!({"path":path.to_string_lossy()}))
            } else {
                print_output(&path.display().to_string())
            }
        }
        Command::Init {
            path,
            with_example_chapter,
            with_example,
            dry_run,
            json,
        } => {
            if path.exists() && !path.is_dir() {
                return Err(fail("Vault path must be a directory"));
            }
            if with_example {
                if dry_run {
                    threadmark_core::Vault::check_example_destination(&path).map_err(fail)?;
                } else {
                    threadmark_core::Vault::init_with_example(&path).map_err(fail)?;
                }
            } else if !dry_run {
                if with_example_chapter {
                    threadmark_core::Vault::init_with_example_chapter(&path)
                } else {
                    threadmark_core::Vault::init(&path)
                }
                .map_err(fail)?;
            }
            if json {
                report(
                    &json!({"path":path.to_string_lossy(),"dry_run":dry_run,"with_example_chapter":with_example_chapter,"with_example":with_example}),
                )
            } else if dry_run {
                let suffix = if with_example {
                    " with The Dead Man's Key"
                } else {
                    ""
                };
                print_output(&format!("Would initialize {}{suffix}", path.display()))
            } else {
                print_output(&path.display().to_string())
            }
        }
        Command::Move {
            vault,
            json,
            dry_run,
            after,
            new_act,
            description,
            source,
            target,
        } => {
            let root = Target { vault, json }.root()?;
            let mut book = threadmark_core::reorder::Book::load(&root).map_err(fail)?;
            if let Some(title) = new_act {
                book.add_act(&title, description.as_deref().unwrap_or_default())
                    .map_err(fail)?;
            } else if let (Some(from), Some(to)) = (source, target) {
                book.relocate(&from, &to, after).map_err(fail)?;
            } else {
                if json {
                    return report(book.outline());
                }
                fn lines(item: &threadmark_core::reorder::Item, out: &mut Vec<String>) {
                    out.push(format!("{}  {}", item.address, item.label));
                    for child in &item.children {
                        lines(child, out)
                    }
                }
                let mut out = Vec::new();
                lines(book.outline(), &mut out);
                return print_output(&out.join("\n"));
            }
            if !dry_run {
                book.apply(&root, false).map_err(fail)?
            }
            let paths = book.changed();
            if json {
                report(&json!({"changed":paths,"dry_run":dry_run}))
            } else {
                print_output(&paths.join("\n"))
            }
        }
        Command::Plot(args) => plot::run(args),
        Command::Health { target, chapter } => automation::health(target, chapter),
        Command::Outline { target, scenes } => automation::outline(target, scenes),
        Command::Lint { target, dialect } => automation::lint(target, dialect.as_deref()),
        Command::Export(args) => automation::export(args),
        Command::Search {
            json,
            mut terms,
            scope,
            case_sensitive,
            whole_word,
            fuzzy,
        } => {
            let query = terms
                .pop()
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| (2, "Provide a search query".into()))?;
            let vault = terms.pop().map(PathBuf::from);
            automation::search(
                Target { vault, json },
                threadmark_core::index::search::Request {
                    query,
                    scope,
                    case_sensitive,
                    whole_word,
                    fuzzy,
                    drafts: vec![],
                },
            )
        }
        Command::Validate(target) => operations::validate(target),
        Command::Index(action) => operations::index(action),
        Command::Goal(action) => operations::goal(action),
        Command::History {
            vault,
            json,
            action,
        } => operations::history(vault, json, action),
        Command::Completions { shell } => {
            let mut buffer = Vec::new();
            clap_complete::generate(shell, &mut Cli::command(), "threadmark", &mut buffer);
            print_output(&String::from_utf8(buffer).map_err(fail)?)
        }
    }
}

fn ner(path: &Path, json: bool) -> Result<(), (u8, String)> {
    use threadmark_core::{
        extractor::{DictionaryExtractor, EntityExtractor},
        settings::{EntityExtractionBackend, Settings},
    };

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

fn stats(path: Option<PathBuf>, json: bool) -> ResultCli {
    let content = match path {
        Some(path) if path != Path::new("-") => fs::read_to_string(&path).map_err(|error| {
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
