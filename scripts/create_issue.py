#!/usr/bin/env python3
"""Create a Threadmark issue or attach existing issues to the roadmap.

From the repository root, with GitHub CLI authenticated:
  python3 scripts/create_issue.py -t "Add a preview" -b "Render Markdown." -l ui-editor --dry-run
  python3 scripts/create_issue.py -i 60 61 62 63 64 65 66 67 68 69 --status "In Progress"

Remove --dry-run to create. Project writes require gh auth refresh -s project.
Existing issue mode changes only project membership and the specified status.
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path


def gh(*args, payload=None):
    cmd = ["gh", *args]
    if payload is not None:
        cmd.extend(["--input", "-"])
    result = subprocess.run(
        cmd,
        text=True,
        stdout=subprocess.PIPE,
        check=True,
        input=json.dumps(payload) if payload is not None else None,
    )
    return json.loads(result.stdout or "null")


def find(rows, key, value):
    matches = [row for row in rows if row[key] == value]
    if len(matches) != 1:
        raise ValueError(f"Expected one match for {key}={value!r}, found {len(matches)}")
    return matches[0]


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("-t", "--title")
    mode.add_argument("-i", "--issue", type=int, nargs="+", action="extend", help="Existing issue numbers")
    body = parser.add_mutually_exclusive_group()
    body.add_argument("-b", "--body")
    body.add_argument("--body-file", type=Path)
    parser.add_argument("-l", "--labels", help="Comma-separated labels added to default labels")
    parser.add_argument("--type")
    parser.add_argument("-m", "--milestone")
    parser.add_argument("-p", "--project")
    parser.add_argument("--status", help="Defaults to Todo for new issues")
    parser.add_argument("--no-project", action="store_true")
    parser.add_argument("--dry-run", action="store_true", help="Validate against GitHub without writing")
    args = parser.parse_args()
    if args.issue and any(
        v is not None for v in (args.body, args.body_file, args.labels, args.type, args.milestone)
    ):
        parser.error("Existing issues support project and status updates only")
    if args.no_project and (args.issue or args.status or args.project):
        parser.error("--no-project requires creation mode without project options")

    # Read only the shared plain-text defaults, without loading credentials.
    defaults = {}
    config = Path(__file__).with_name(".pr.env")
    if config.exists():
        for line in config.read_text(encoding="utf-8").splitlines():
            key, _, value = line.partition("=")
            if key.startswith("PR_DEFAULT_"):
                defaults[key] = value.strip().strip("'\"")
    repo = gh("repo", "view", "--json", "nameWithOwner")["nameWithOwner"]
    owner = repo.split("/")[0]
    api = f"repos/{repo}"
    urls = []
    if args.issue:
        for number in dict.fromkeys(args.issue):
            issue = gh("api", f"{api}/issues/{number}")
            if "pull_request" in issue:
                parser.error(f"#{number} is a pull request")
            urls.append(issue["html_url"])
    else:
        text = args.body_file.read_text(encoding="utf-8") if args.body_file else args.body
        if not args.title.strip() or not text or not text.strip():
            parser.error("Provide a title and --body or --body-file")
        labels = defaults.get("PR_DEFAULT_LABELS", "enhancement") + "," + (args.labels or "")
        labels = sorted({label.strip() for label in labels.split(",") if label.strip()})
        available = gh("api", f"{api}/labels?per_page=100")
        for label in labels:
            find(available, "name", label)
        milestone = args.milestone or defaults.get("PR_DEFAULT_MILESTONE", "v0.2: Tauri Editor Shell")
        target = find(gh("api", f"{api}/milestones?per_page=100"), "title", milestone)
        payload = {
            "title": args.title,
            "body": text,
            "labels": labels,
            "type": args.type or "Feature",
            "milestone": target["number"],
        }
        print(repo, milestone, json.dumps(payload, ensure_ascii=False))

    if not args.no_project:
        title = args.project or defaults.get("PR_DEFAULT_PROJECT", "Threadmark Roadmap")
        projects = gh("project", "list", "--owner", owner, "--format", "json", "--limit", "100")
        project = find(projects["projects"], "title", title)
        flags = [str(project["number"]), "--owner", owner, "--format", "json"]
        status = args.status if args.issue else args.status or "Todo"
        if status:
            fields = gh("project", "field-list", *flags)["fields"]
            field = find(fields, "name", "Status")
            option = find(field["options"], "name", status)
        print(title, status or "(preserve status)", *urls)
    if args.dry_run:
        return
    if not args.issue:
        created = gh("api", f"{api}/issues", "--method", "POST", payload=payload)
        print(created["html_url"], flush=True)
        urls.append(created["html_url"])
    if args.no_project:
        return
    for url in urls:
        try:
            item = gh("project", "item-add", *flags, "--url", url)
            if status:
                gh(
                    "project",
                    "item-edit",
                    "--id",
                    item["id"],
                    "--project-id",
                    project["id"],
                    "--field-id",
                    field["id"],
                    "--single-select-option-id",
                    option["id"],
                    "--format",
                    "json",
                )
            print(f"Updated {url}", flush=True)
        except subprocess.CalledProcessError:
            print(
                f"Project update failed for {url}. Check gh auth refresh -s project. "
                f"Retry with --issue {url.rsplit('/', 1)[1]} and the same project/status.",
                file=sys.stderr,
            )
            raise


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))
