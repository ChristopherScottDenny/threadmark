#!/usr/bin/env bash
# Sample-input checks for .github/scripts/branch-policy.sh. Usage: tests/branch-policy/test.sh
set -u
script="$(dirname "$0")/../../.github/scripts/branch-policy.sh"
failed=0
check() { # expected head base body [head repo] [base repo]
  HEAD_REF="$2" BASE_REF="$3" PR_BODY="$4" HEAD_REPO="${5-owner/repo}" BASE_REPO="${6-owner/repo}" bash "$script" >/dev/null 2>&1
  local rc=$?
  if { [[ $1 == pass && $rc -eq 0 ]] || [[ $1 == fail && $rc -ne 0 ]]; }; then
    echo "ok   $1: $2 -> $3"
  else
    echo "FAIL expected $1: $2 -> $3 (rc=$rc)"
    failed=1
  fi
}
unset PR_TITLE
PR_TITLE='feat(cli)!: Change export defaults' check pass feature/vault-init develop "Closes #1"
PR_TITLE='fix: Restore save' check pass hotfix/crash-on-open main "Fixes #2"
PR_TITLE='Update notes' check fail feature/vault-init develop "Closes #1"
PR_TITLE='feat: ' check fail feature/vault-init develop "Closes #1"
PR_TITLE='Release Threadmark v0.5.0' check pass develop main ""
check pass feature/vault-init develop "Closes #1"
check fail feature/vault-init develop "no issue"
check fail feature/vault-init main "Closes #1"
check fail feature/Bad_Name develop "Closes #1"
check pass hotfix/crash-on-open main "Fixes #2"
check fail hotfix/crash-on-open develop "Fixes #2"
check pass develop main ""
check fail develop main "" fork/repo owner/repo
check fail develop main "Closes #1" fork/repo owner/repo
check fail develop main "" "" owner/repo
check fail develop main "" owner/repo ""
check fail develop develop ""
check pass main develop "Refs #3"
check fail main develop "Refs #3" fork/repo owner/repo
check fail main develop "Refs #3" "" owner/repo
check fail main develop "Refs #3" owner/repo ""
check fail main main "Refs #3"
check fail release/1.0.0 main "Closes #1"
check fail release/1.0.0 develop "Closes #1"
check fail feature/x-y main "Closes #1"
check fail random develop "Closes #1"
check pass feature/vault-init develop "Closes #1" fork/repo owner/repo
check pass hotfix/crash-on-open main "Fixes #2" fork/repo owner/repo
check pass dependabot/cargo/develop/rusqlite-0.43.0 develop ""
check fail dependabot/cargo/develop/rusqlite-0.43.0 main ""
check fail dependabot/cargo/develop/rusqlite-0.43.0 develop "" fork/repo owner/repo
exit "$failed"
