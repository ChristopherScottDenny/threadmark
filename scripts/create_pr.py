#!/usr/bin/env python3
"""Create a GitHub pull request from a clean, committed branch.

Example:
  python3 scripts/create_pr.py --title "Add scene navigation" --issue 123 \
    --summary "Add scene navigation to the editor." \
    --change "Allow selecting scenes from the chapter explorer." \
    --test-result "pnpm build — passed" --docs-status updated --dry-run

Remove --dry-run to push the branch and create the pull request. Run
scripts/pr-checklist.sh for the selected base before creating the PR.
"""
import argparse
import os
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path


SCRIPT_DIR = Path(__file__).resolve().parent
TEMPLATE_HEADINGS = [
    "Summary",
    "Related issue",
    "Changes",
    "Testing",
    "Documentation",
    "Checklist",
]
FEATURE_BRANCH = re.compile(r"feature/[a-z0-9]+(?:-[a-z0-9]+)*\Z")
HOTFIX_BRANCH = re.compile(r"hotfix/[a-z0-9]+(?:-[a-z0-9]+)*\Z")
ISSUE_REFERENCE = re.compile(
    r"(?i)(?:^|[^a-z0-9])(?:closes|fixes|refs)\s+#[0-9]+\b"
)


class PRScriptError(Exception):
    """A user-facing error while preparing or creating a pull request."""


def parse_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.is_file():
        return values

    for line_number, raw_line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        if not separator or not key.strip():
            raise PRScriptError(f"Invalid setting in {path}:{line_number}")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        values[key.strip()] = value
    return values


def run_command(
    command: list[str],
    *,
    cwd: Path,
    input_text: str | None = None,
) -> str:
    try:
        result = subprocess.run(
            command,
            cwd=cwd,
            input=input_text,
            text=True,
            capture_output=True,
            check=False,
        )
    except FileNotFoundError as exc:
        raise PRScriptError(f"Required command not found: {command[0]}") from exc

    if result.returncode:
        detail = result.stderr.strip() or result.stdout.strip()
        message = f"Command failed ({result.returncode}): {shlex.join(command)}"
        if detail:
            message = f"{message}\n{detail}"
        raise PRScriptError(message)
    return result.stdout.strip()


def infer_base(branch: str) -> str:
    if FEATURE_BRANCH.fullmatch(branch) or branch.startswith("dependabot/"):
        return "develop"
    if HOTFIX_BRANCH.fullmatch(branch) or branch == "develop":
        return "main"
    if branch == "main":
        return "develop"
    raise PRScriptError(
        f"Unsupported branch '{branch}'. Use feature/<kebab-case>, "
        "hotfix/<kebab-case>, dependabot/*, develop, or main."
    )


def infer_title_prefix(branch: str) -> str:
    if FEATURE_BRANCH.fullmatch(branch):
        return "feat: "
    if HOTFIX_BRANCH.fullmatch(branch):
        return "fix: "
    return ""


def section_bounds(lines: list[str], title: str) -> tuple[int, int]:
    heading = f"## {title}"
    starts = [index for index, line in enumerate(lines) if line == heading]
    if len(starts) != 1:
        raise PRScriptError(f"PR body must contain exactly one '{heading}' section.")
    start = starts[0] + 1
    end = next(
        (index for index in range(start, len(lines)) if lines[index].startswith("## ")),
        len(lines),
    )
    return start, end


def section_content(body: str, title: str) -> str:
    lines = body.splitlines()
    start, end = section_bounds(lines, title)
    return "\n".join(lines[start:end])


def insert_section_lines(
    lines: list[str],
    title: str,
    additions: list[str],
    *,
    marker: str | None = None,
    remove_placeholder: bool = False,
) -> None:
    start, end = section_bounds(lines, title)
    if marker is not None:
        markers = [index for index in range(start, end) if lines[index].strip() == marker]
        if len(markers) != 1:
            raise PRScriptError(f"PR template section '{title}' is missing '{marker}'.")
        insert_at = markers[0] + 1
        lines[insert_at:insert_at] = ["", *additions]
        return

    if remove_placeholder:
        placeholders = [index for index in range(start, end) if lines[index].strip() == "-"]
        if len(placeholders) == 1:
            lines[placeholders[0] : placeholders[0] + 1] = additions
            return

    insert_at = end
    while insert_at > start and not lines[insert_at - 1].strip():
        insert_at -= 1
    lines[insert_at:insert_at] = ["", *additions]


def render_template(
    template: str,
    *,
    summary: str,
    issues: list[int],
    changes: list[str],
    test_results: list[str],
    docs_status: str,
) -> str:
    if not summary.strip():
        raise PRScriptError("--summary cannot be empty.")
    if not changes or any(not item.strip() for item in changes):
        raise PRScriptError("Provide at least one non-empty --change.")
    if not test_results or any(not item.strip() for item in test_results):
        raise PRScriptError(
            "Provide at least one --test-result; use 'Not run: <reason>' when appropriate."
        )
    if docs_status not in {"updated", "none"}:
        raise PRScriptError("--docs-status must be 'updated' or 'none'.")

    lines = template.rstrip().splitlines()
    summary_lines = summary.strip().splitlines()
    insert_section_lines(lines, "Summary", summary_lines)
    if issues:
        insert_section_lines(
            lines,
            "Related issue",
            [f"Closes #{number}" for number in issues],
        )
    insert_section_lines(
        lines,
        "Changes",
        [f"- {change.strip().removeprefix('- ').strip()}" for change in changes],
        remove_placeholder=True,
    )
    insert_section_lines(
        lines,
        "Testing",
        [f"- {result.strip()}" for result in test_results],
        marker="Test results:",
    )

    start, end = section_bounds(lines, "Documentation")
    for index in range(start, end):
        if lines[index] == "- [ ] Documentation updated where needed":
            checkbox = "[x]" if docs_status == "updated" else "[ ]"
            lines[index] = f"- {checkbox} Documentation updated where needed"
        elif lines[index] == "- [ ] No documentation changes needed":
            checkbox = "[x]" if docs_status == "none" else "[ ]"
            lines[index] = f"- {checkbox} No documentation changes needed"

    body = "\n".join(lines).strip() + "\n"
    validate_body(body)
    return body


def add_issue_closures(body: str, issues: list[int]) -> str:
    if not issues:
        return body
    existing = {
        int(match.group(1))
        for match in re.finditer(
            r"(?i)(?:closes|fixes|refs)\s+#([0-9]+)", strip_comments(body)
        )
    }
    missing = [number for number in issues if number not in existing]
    if missing:
        lines = body.rstrip().splitlines()
        insert_section_lines(
            lines,
            "Related issue",
            [f"Closes #{number}" for number in missing],
        )
        body = "\n".join(lines).strip() + "\n"
    return body


def strip_comments(text: str) -> str:
    return re.sub(r"<!--.*?-->", "", text, flags=re.DOTALL)


def validate_body(body: str) -> None:
    lines = body.splitlines()
    headings = [line[3:] for line in lines if line.startswith("## ")]
    if headings != TEMPLATE_HEADINGS:
        raise PRScriptError(
            "PR body must use the repository template headings in their original order."
        )

    summary = strip_comments(section_content(body, "Summary")).strip()
    if not summary:
        raise PRScriptError("PR body is missing its Summary.")

    changes = [
        line.strip()
        for line in strip_comments(section_content(body, "Changes")).splitlines()
        if line.strip().startswith("- ") and line.strip() != "-"
    ]
    if not changes:
        raise PRScriptError("PR body must list at least one change.")

    testing = section_content(body, "Testing").splitlines()
    result_markers = [index for index, line in enumerate(testing) if line.strip() == "Test results:"]
    if len(result_markers) != 1:
        raise PRScriptError("PR body must contain a 'Test results:' entry.")
    results = strip_comments("\n".join(testing[result_markers[0] + 1 :])).strip()
    if not results:
        raise PRScriptError("PR body must include exact test commands and results.")

    documentation = section_content(body, "Documentation")
    updated = "- [x] Documentation updated where needed" in documentation
    no_changes = "- [x] No documentation changes needed" in documentation
    if updated == no_changes:
        raise PRScriptError(
            "Check exactly one documentation option in the PR body."
        )


def validate_branch(branch: str, base: str, body: str) -> None:
    if FEATURE_BRANCH.fullmatch(branch):
        expected, needs_issue = "develop", True
    elif HOTFIX_BRANCH.fullmatch(branch):
        expected, needs_issue = "main", True
    elif branch.startswith("dependabot/"):
        expected, needs_issue = "develop", False
    elif branch == "develop":
        expected, needs_issue = "main", False
    elif branch == "main":
        expected, needs_issue = "develop", True
    else:
        raise PRScriptError(
            f"Unsupported branch '{branch}'. Use feature/<kebab-case>, "
            "hotfix/<kebab-case>, dependabot/*, develop, or main."
        )

    if base != expected:
        raise PRScriptError(f"Branch '{branch}' must target '{expected}', not '{base}'.")
    if needs_issue and not ISSUE_REFERENCE.search(strip_comments(body)):
        raise PRScriptError(
            "PR body must reference an issue with Closes, Fixes, or Refs #N."
        )


def positive_int(value: str) -> int:
    try:
        number = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("must be a positive issue number") from exc
    if number < 1:
        raise argparse.ArgumentTypeError("must be a positive issue number")
    return number


def split_csv(value: str) -> list[str]:
    return [part.strip() for part in value.split(",") if part.strip()]


def resolve_repo_path(value: str, repo_dir: Path) -> Path:
    path = Path(value).expanduser()
    return path if path.is_absolute() else repo_dir / path


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--title", "-t", required=True, help="Pull request title")
    parser.add_argument("--title-prefix", help="Override the branch-based title prefix")
    parser.add_argument(
        "--summary",
        help="What changed and why (required unless --body-file is supplied)",
    )
    parser.add_argument(
        "--change",
        action="append",
        help="A change to list in the PR body; may be passed multiple times",
    )
    parser.add_argument(
        "--test-result",
        action="append",
        help="Exact test command and result; may be repeated",
    )
    parser.add_argument(
        "--docs-status",
        choices=("updated", "none"),
        help="Whether documentation was updated or no docs change was needed",
    )
    parser.add_argument(
        "--body-file",
        type=Path,
        help="Use a completed PR body file instead of generating one from the template",
    )
    parser.add_argument("--labels", "-l", help="Comma-separated labels added to defaults")
    parser.add_argument(
        "--issue",
        "-i",
        action="append",
        type=positive_int,
        help="Issue number to close; may be passed multiple times",
    )
    parser.add_argument("--project", "-p", help="Override the default GitHub Project title")
    parser.add_argument("--milestone", "-m", help="Override the default milestone name")
    parser.add_argument("--reviewers", "-r", help="Comma-separated GitHub usernames")
    parser.add_argument("--base", "-b", help="Override the branch-based target")
    parser.add_argument("--draft", "-d", action="store_true", default=None, help="Create a draft PR")
    parser.add_argument("--no-draft", action="store_false", dest="draft", help="Create a ready PR")
    parser.add_argument(
        "--env",
        type=Path,
        help="Configuration file (defaults to scripts/.pr.env)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and print the PR details without pushing or creating it",
    )
    return parser


def create_pr(args: argparse.Namespace) -> str:
    repo_dir = Path(
        run_command(["git", "rev-parse", "--show-toplevel"], cwd=SCRIPT_DIR)
    )
    branch = run_command(
        ["git", "branch", "--show-current"],
        cwd=repo_dir,
    )
    if not branch:
        raise PRScriptError("Detached HEAD state. Checkout a branch first.")

    env_path = args.env or SCRIPT_DIR / ".pr.env"
    if not env_path.is_absolute():
        env_path = Path.cwd() / env_path
    settings = parse_env_file(env_path)
    settings.update(os.environ)

    issues = list(dict.fromkeys(args.issue or []))
    base = args.base or settings.get("PR_BASE") or infer_base(branch)

    body_file = args.body_file or (
        Path(settings["PR_BODY_FILE"]) if settings.get("PR_BODY_FILE") else None
    )
    body_inputs = (
        args.summary,
        args.change,
        args.test_result,
        args.docs_status,
    )
    if body_file:
        if any(value is not None for value in body_inputs):
            raise PRScriptError(
                "Use either --body-file or the summary/change/test-result/docs-status options, not both."
            )
        body_path = resolve_repo_path(str(body_file), repo_dir)
        body = body_path.read_text(encoding="utf-8")
        body = add_issue_closures(body, issues)
        validate_body(body)
    else:
        if any(value is None for value in body_inputs):
            raise PRScriptError(
                "Provide --summary, at least one --change, at least one --test-result, "
                "and --docs-status, or use --body-file."
            )
        template_value = settings.get(
            "PR_TEMPLATE_FILE", ".github/pull_request_template.md"
        )
        template_path = resolve_repo_path(template_value, repo_dir)
        template = template_path.read_text(encoding="utf-8")
        body = render_template(
            template,
            summary=args.summary,
            issues=issues,
            changes=args.change,
            test_results=args.test_result,
            docs_status=args.docs_status,
        )
    validate_branch(branch, base, body)

    title_prefix = (
        args.title_prefix
        if args.title_prefix is not None
        else settings.get("PR_TITLE_PREFIX", infer_title_prefix(branch))
    )
    title = f"{title_prefix}{args.title.strip()}"
    if not args.title.strip():
        raise PRScriptError("--title cannot be empty.")

    default_labels = split_csv(settings.get("PR_DEFAULT_LABELS", ""))
    labels = list(dict.fromkeys(default_labels + split_csv(args.labels or "")))
    assignees = split_csv(settings.get("PR_DEFAULT_ASSIGNEES", ""))
    reviewers = split_csv(args.reviewers or "")
    project = args.project if args.project is not None else settings.get("PR_DEFAULT_PROJECT", "")
    milestone = (
        args.milestone
        if args.milestone is not None
        else settings.get("PR_DEFAULT_MILESTONE", "")
    )
    draft_setting = settings.get("PR_DRAFT", "false").strip().lower()
    is_draft = (
        args.draft
        if args.draft is not None
        else draft_setting in {"1", "true", "yes", "on"}
    )

    gh_command = [
        "gh",
        "pr",
        "create",
        "--base",
        base,
        "--title",
        title,
        "--body-file",
        "-",
    ]
    for label in labels:
        gh_command.extend(["--label", label])
    for assignee in assignees:
        gh_command.extend(["--assignee", assignee])
    for reviewer in reviewers:
        gh_command.extend(["--reviewer", reviewer])
    if project:
        gh_command.extend(["--project", project])
    if milestone:
        gh_command.extend(["--milestone", milestone])
    if is_draft:
        gh_command.append("--draft")

    if args.dry_run:
        print(f"Branch: {branch} -> {base}")
        print(f"Title: {title}")
        print(f"Would run: git push --set-upstream origin {shlex.quote(branch)}")
        print(f"Would run: {shlex.join(gh_command)} < PR body on stdin")
        print("\n--- PR body ---")
        print(body, end="")
        return ""

    if shutil.which("gh") is None:
        raise PRScriptError("GitHub CLI 'gh' is required; install it and retry.")
    run_command(["gh", "auth", "status"], cwd=repo_dir)
    run_command(
        ["git", "remote", "get-url", "origin"],
        cwd=repo_dir,
    )
    dirty = run_command(
        ["git", "status", "--porcelain", "--untracked-files=normal"],
        cwd=repo_dir,
    )
    if dirty:
        raise PRScriptError(
            "Working tree is not clean. Commit or stash changes before creating a PR."
        )

    print(f"Fetching origin/{base}...")
    run_command(["git", "fetch", "origin", base], cwd=repo_dir)
    print(f"Pushing '{branch}' to origin...")
    push_output = run_command(
        ["git", "push", "--set-upstream", "origin", branch],
        cwd=repo_dir,
    )
    if push_output:
        print(push_output)

    print("Creating pull request...")
    url = run_command(gh_command, cwd=repo_dir, input_text=body)
    if url:
        print(url)
    return url


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        create_pr(args)
        return 0
    except (OSError, PRScriptError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
