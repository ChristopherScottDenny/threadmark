//! Threadmark CLI — Command-line interface for the Threadmark story writing system.

use std::{
    ffi::OsString,
    fs,
    io::{self, IsTerminal, Read, Write},
    path::Path,
    process::ExitCode,
};

const HELP: &str = "\
Usage: threadmark stats [--json] [<file>|-]

Inspect one Markdown document. Use - for stdin, or omit the file when piping
input to stdin. Use -- before a file name that starts with a dash.

Options:
  --json    Print a JSON object instead of human-readable statistics
  -h, --help    Show this help

Output keys: words, wikilinks, unique_wikilinks, has_frontmatter
Exit codes: 0 success, 1 I/O or parse error, 2 invalid usage";

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err((code, message)) => {
            eprintln!("threadmark: {message}");
            ExitCode::from(code)
        }
    }
}

fn run() -> Result<(), (u8, String)> {
    let mut args = std::env::args_os().skip(1);
    match args.next() {
        None => print_output(&format!("Threadmark CLI v{}", threadmark_core::version())),
        Some(command) if command == "--help" || command == "-h" => {
            if args.next().is_some() {
                return Err((2, "unexpected argument after --help".into()));
            }
            print_output(HELP)
        }
        Some(command) if command == "stats" => stats(args),
        Some(command) => Err((2, format!("unknown command {:?}; use --help", command))),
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
