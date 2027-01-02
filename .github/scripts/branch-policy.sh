#!/usr/bin/env bash
# Validates PR head/base pairing. Inputs: HEAD_REF, BASE_REF, HEAD_REPO, BASE_REPO, PR_BODY (env).
set -euo pipefail
: "${HEAD_REF?Set HEAD_REF to the pull request branch}"
fail=0
err() {
  echo "::error::$1"
  fail=1
}

kebab='[a-z0-9]+(-[a-z0-9]+)*'
feature_re="^feature/${kebab}$"
hotfix_re="^hotfix/${kebab}$"
needs_issue=1

if [[ "$HEAD_REF" =~ $feature_re ]]; then
  [[ "$BASE_REF" == "develop" ]] || err "feature/* branches must target develop (got '$BASE_REF')."
elif [[ "$HEAD_REF" =~ $hotfix_re ]]; then
  [[ "$BASE_REF" == "main" ]] || err "hotfix/* branches must target main (got '$BASE_REF')."
elif [[ "$HEAD_REF" == dependabot/* ]]; then
  [[ "$BASE_REF" == "develop" ]] || err "dependabot/* branches must target develop (got '$BASE_REF')."
  [[ -n "${HEAD_REPO:-}" && "$HEAD_REPO" == "${BASE_REPO:-}" ]] || err "dependabot/* branches must originate from the base repository."
  needs_issue=0
elif [[ "$HEAD_REF" == "develop" ]]; then
  [[ "$BASE_REF" == "main" ]] || err "develop may only be merged into main as a release (got '$BASE_REF')."
  if [[ -n "${HEAD_REPO:-}" && "$HEAD_REPO" == "${BASE_REPO:-}" ]]; then
    needs_issue=0
  else
    err "develop releases must originate from the base repository."
  fi
elif [[ "$HEAD_REF" == "main" ]]; then
  [[ "$BASE_REF" == "develop" ]] || err "main may only be merged back into develop (got '$BASE_REF')."
  [[ -n "${HEAD_REPO:-}" && "$HEAD_REPO" == "${BASE_REPO:-}" ]] || err "main back-merges must originate from the base repository."
else
  err "Branch '$HEAD_REF' must be feature/<kebab-case>, hotfix/<kebab-case>, dependabot/* (dependency updates into develop), develop (release into main), or main (back-merge into develop); see docs/GIT_WORKFLOW.md."
fi

if [[ "$BASE_REF" == "main" && "$HEAD_REF" != "develop" && ! "$HEAD_REF" =~ $hotfix_re ]]; then
  err "main accepts pull requests only from develop and hotfix/* (got '$HEAD_REF')."
fi

# Feature and hotfix titles become the default subject for squash merges.
title_re='^(feat|fix|perf|docs|security|refactor|revert|build|chore|ci|style|test)(\([a-zA-Z0-9._/-]+\))?!?: [^[:space:]]'
if [[ -n "${PR_TITLE+x}" && ("$HEAD_REF" =~ $feature_re || "$HEAD_REF" =~ $hotfix_re) && ! "$PR_TITLE" =~ $title_re ]]; then
  err "Use a Conventional Commit title, for example feat(editor): Add chapter bookmarks."
fi

issue_body="${PR_BODY:-}"
while [[ "$issue_body" == *'<!--'* ]]; do
  before_comment="${issue_body%%<!--*}"
  after_start="${issue_body#*<!--}"
  if [[ "$after_start" == *'-->'* ]]; then
    issue_body="${before_comment} ${after_start#*-->}"
  else
    issue_body="$before_comment"
  fi
done
issue_re='(^|[^[:alnum:]])([Cc]loses|[Ff]ixes|[Rr]efs)[[:space:]]+#[0-9]+'
if [[ "$needs_issue" == 1 ]] && ! [[ "$issue_body" =~ $issue_re ]]; then
  err "PR body must reference an issue (Closes/Fixes/Refs #N)."
fi

exit "$fail"
