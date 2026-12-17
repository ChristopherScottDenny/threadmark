#!/usr/bin/env python3
import os
import subprocess
import sys
from pathlib import Path
from typing import List, Optional

import typer
from dotenv import load_dotenv

app = typer.Typer(help="Automate GitHub Pull Request creation via gh CLI.")


def run_cmd(cmd: list[str], capture: bool = False) -> str:
    """Run a shell command safely without shell=True."""
    try:
        result = subprocess.run(
            cmd,
            check=True,
            text=True,
            capture_output=capture,
        )
        return result.stdout.strip() if capture else ""
    except subprocess.CalledProcessError as e:
        typer.secho(f"Command failed: {' '.join(cmd)}", fg=typer.colors.RED, err=True)
        if e.stderr:
            typer.secho(e.stderr.strip(), fg=typer.colors.RED, err=True)
        sys.exit(e.returncode)


@app.command()
def create(
    title: str = typer.Option(..., "--title", "-t", help="Pull request title"),
    labels: Optional[str] = typer.Option(
        None, "--labels", "-l", help="Comma-separated labels (appends to defaults)"
    ),
    issues: Optional[List[int]] = typer.Option(
        None, "--issue", "-i", help="Issue number(s) to close (can be passed multiple times)"
    ),
    project: Optional[str] = typer.Option(
        None, "--project", "-p", help="Override default GitHub Project title"
    ),
    milestone: Optional[str] = typer.Option(
        None, "--milestone", "-m", help="Override default Milestone name"
    ),
    reviewers: Optional[str] = typer.Option(
        None, "--reviewers", "-r", help="Comma-separated GitHub usernames"
    ),
    base: Optional[str] = typer.Option(
        None, "--base", "-b", help="Override target base branch"
    ),
    draft: Optional[bool] = typer.Option(
        None, "--draft", "-d", help="Open as a draft PR"
    ),
    env_file: Path = typer.Option(
        Path(".pr.env"), "--env", help="Path to environment configuration file"
    ),
):
    # 1. Load environment defaults
    if env_file.exists():
        load_dotenv(dotenv_path=env_file)
    else:
        typer.secho(f"Warning: {env_file} not found. Using fallback defaults.", fg=typer.colors.YELLOW)

    target_base = base or os.getenv("PR_BASE", "main")
    title_prefix = os.getenv("PR_TITLE_PREFIX", "")
    body_file_path = os.getenv("PR_BODY_FILE", "")
    default_labels = os.getenv("PR_DEFAULT_LABELS", "")
    assignees = os.getenv("PR_DEFAULT_ASSIGNEES", "")
    target_project = project if project is not None else os.getenv("PR_DEFAULT_PROJECT", "")
    target_milestone = milestone if milestone is not None else os.getenv("PR_DEFAULT_MILESTONE", "")
    is_draft = draft if draft is not None else os.getenv("PR_DRAFT", "false").lower() == "true"

    # 2. Merge default and CLI labels
    combined_labels = [
        lbl.strip()
        for lbl in f"{default_labels},{labels or ''}".split(",")
        if lbl.strip()
    ]
    # Deduplicate while preserving order
    unique_labels = ",".join(dict.fromkeys(combined_labels))

    # 3. Verify branch and push to remote
    current_branch = run_cmd(["git", "branch", "--show-current"], capture=True)
    if not current_branch:
        typer.secho("Error: Detached HEAD state. Checkout a branch first.", fg=typer.colors.RED, err=True)
        sys.exit(1)

    if current_branch == target_base:
        typer.secho(
            f"Error: You are currently on '{target_base}'. Switch to a feature branch first.",
            fg=typer.colors.RED,
            err=True,
        )
        sys.exit(1)

    typer.echo(f"Pushing '{current_branch}' to origin...")
    run_cmd(["git", "push", "-u", "origin", current_branch])

    # 4. Assemble PR body (Template + Closing Issues)
    body_sections: list[str] = []
    if body_file_path and Path(body_file_path).is_file():
        body_sections.append(Path(body_file_path).read_text(encoding="utf-8").strip())

    if issues:
        closes_lines = "\n".join(f"Closes #{issue_num}" for issue_num in issues)
        body_sections.append(closes_lines)

    final_body = "\n\n".join(body_sections)

    # 5. Build gh pr create command
    full_title = f"{title_prefix}{title}"
    gh_cmd = ["gh", "pr", "create", "--base", target_base, "--title", full_title]

    if final_body:
        gh_cmd.extend(["--body", final_body])
    else:
        gh_cmd.append("--fill")

    if unique_labels:
        gh_cmd.extend(["--label", unique_labels])
    if assignees:
        gh_cmd.extend(["--assignee", assignees])
    if reviewers:
        gh_cmd.extend(["--reviewer", reviewers])
    if target_project:
        gh_cmd.extend(["--project", target_project])
    if target_milestone:
        gh_cmd.extend(["--milestone", target_milestone])
    if is_draft:
        gh_cmd.append("--draft")

    # 6. Create PR
    typer.echo("Creating Pull Request...")
    run_cmd(gh_cmd)


if __name__ == "__main__":
    app()
