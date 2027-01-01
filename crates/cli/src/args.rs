use clap::{Args, Parser, Subcommand, ValueEnum};
use std::path::PathBuf;

#[derive(Parser)]
#[command(
    name = "threadmark",
    version,
    about = "Local-first manuscript automation",
    after_help = "Omit VAULT inside a Threadmark vault. Exit codes: 0 success, 1 operation failed, 2 usage, 3 findings."
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Option<Command>,
}

#[derive(Args)]
pub struct Target {
    pub vault: Option<PathBuf>,
    #[arg(long)]
    pub json: bool,
}

#[derive(Subcommand)]
pub enum Command {
    /// Create a vault, preserving existing files
    Init {
        path: PathBuf,
        #[arg(long)]
        with_example_chapter: bool,
        /// Start with The Dead Man's Key in a new or empty folder
        #[arg(long, conflicts_with = "with_example_chapter")]
        with_example: bool,
        #[arg(long)]
        dry_run: bool,
        #[arg(long)]
        json: bool,
    },
    /// Inspect one Markdown file or read stdin with -
    Stats {
        file: Option<PathBuf>,
        #[arg(long)]
        json: bool,
    },
    /// Extract entities using the configured backend
    Ner {
        file: PathBuf,
        #[arg(long)]
        json: bool,
    },
    /// Locate diagnostic logs
    Logs {
        #[arg(long)]
        json: bool,
    },
    /// Inspect or update writing goals
    #[command(subcommand)]
    Goal(Goal),
    /// Inspect or rebuild the disposable SQLite cache
    #[command(subcommand)]
    Index(Index),
    /// Inspect or snapshot local Git history
    History {
        #[arg(long, global = true)]
        vault: Option<PathBuf>,
        #[arg(long, global = true)]
        json: bool,
        #[command(subcommand)]
        action: History,
    },
    /// Inspect or edit saved plot threads, beats and milestones
    Plot(super::plot::Options),
    /// Review chapter properties and character links without writing
    Health {
        #[command(flatten)]
        target: Target,
        #[arg(long)]
        chapter: Option<String>,
    },
    /// Show move addresses, move SOURCE before TARGET or append to a parent
    Move {
        #[arg(long)]
        vault: Option<PathBuf>,
        #[arg(long)]
        json: bool,
        #[arg(long)]
        dry_run: bool,
        #[arg(long, requires = "target")]
        after: bool,
        #[arg(long, conflicts_with = "source")]
        new_act: Option<String>,
        #[arg(long, requires = "new_act")]
        description: Option<String>,
        #[arg(requires = "target")]
        source: Option<String>,
        #[arg(requires = "source")]
        target: Option<String>,
    },
    /// List chapters, word counts and optional scene titles
    Outline {
        #[command(flatten)]
        target: Target,
        #[arg(long)]
        scenes: bool,
    },
    /// Check metadata, document identifiers and entity conflicts without writing
    Validate(Target),
    /// Check spelling and grammar in saved chapter prose
    Lint {
        #[command(flatten)]
        target: Target,
        #[arg(long,default_value="US",value_parser=["US","UK","CA","AU","IN"])]
        dialect: String,
    },
    /// Search saved prose and properties using the desktop query language
    Search {
        #[arg(long)]
        json: bool,
        /// Query alone, or VAULT followed by QUERY
        #[arg(required=true,num_args=1..=2,value_name="VAULT_OR_QUERY")]
        terms: Vec<String>,
        #[arg(long, default_value = "")]
        scope: String,
        #[arg(long)]
        case_sensitive: bool,
        #[arg(long)]
        whole_word: bool,
        #[arg(long)]
        fuzzy: bool,
    },
    /// Render saved chapters to a new manuscript file
    Export(Export),
    /// Print a shell completion script
    Completions { shell: clap_complete::Shell },
}

#[derive(Subcommand)]
pub enum History {
    Status,
    Diff,
    Snapshot {
        #[arg(short, long)]
        message: String,
        #[arg(long)]
        dry_run: bool,
    },
}

#[derive(Subcommand)]
pub enum Index {
    Status(Target),
    Rebuild {
        #[command(flatten)]
        target: Target,
        #[arg(long)]
        dry_run: bool,
    },
}

#[derive(Args)]
pub struct GoalTarget {
    #[command(flatten)]
    pub target: Target,
    #[arg(long)]
    pub chapter: Option<PathBuf>,
}
#[derive(Subcommand)]
pub enum Goal {
    Show(GoalTarget),
    Set {
        #[command(flatten)]
        target: GoalTarget,
        #[arg(long)]
        words: Option<u64>,
        #[arg(long, conflicts_with = "seconds")]
        minutes: Option<f64>,
        #[arg(long)]
        seconds: Option<u64>,
        #[arg(long)]
        wpm: Option<f64>,
        #[arg(long)]
        dry_run: bool,
    },
    Clear {
        #[command(flatten)]
        target: GoalTarget,
        #[arg(long)]
        words: bool,
        #[arg(long)]
        time: bool,
        #[arg(long)]
        wpm: bool,
        #[arg(long)]
        dry_run: bool,
    },
}

#[derive(Clone, Copy, ValueEnum, PartialEq)]
pub enum Format {
    Docx,
    Epub,
    Pdf,
}

#[derive(Args)]
pub struct Export {
    #[command(flatten)]
    pub target: Target,
    /// Defaults to the output extension
    #[arg(long)]
    pub format: Option<Format>,
    #[arg(short, long)]
    pub output: PathBuf,
    /// Vault-relative chapter path, repeat to select multiple chapters
    #[arg(long)]
    pub chapter: Vec<String>,
    /// DOCX only
    #[arg(long,value_parser=["standard-manuscript","reading-copy"])]
    pub preset: Option<String>,
    /// DOCX only
    #[arg(long)]
    pub title_page: bool,
    /// DOCX only
    #[arg(long)]
    pub scene_separator: Option<String>,
    /// Render in memory and report size without writing
    #[arg(long)]
    pub dry_run: bool,
    /// Replace an existing regular output file
    #[arg(long)]
    pub force: bool,
}
