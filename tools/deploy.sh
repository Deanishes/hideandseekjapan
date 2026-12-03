#!/bin/bash
# tools/deploy.sh "summary of the change"
#
# Run from a checkout of github.com/Deanishes/hideandseekjapan on the `source` branch, after
# `cd web && npm run build` and the tests have passed. It:
#   1. commits the source (everything except .claude/) and pushes the `source` branch;
#   2. copies web/dist onto the `main` branch (GitHub Pages: hideandseekjapan.com), keeping CNAME and .nojekyll;
#   3. if DCC_DIR points at a clone of Deanishes/dcc-site, replaces ONLY its hide-and-seek-japan/ folder
#      (the temporary mirror) and pushes. Nothing else in dcc-site is touched.
#
# Commit messages are plain summaries of the change (never the user's prompts). Set COMMIT_TRAILER to
# append attribution lines, e.g. COMMIT_TRAILER=$'\n\nCo-Authored-By: ...'.
# DRY_RUN=1 does everything except pushing.
set -eo pipefail
MSG="${1:?usage: tools/deploy.sh \"summary of the change\"}"
MSG="$MSG${COMMIT_TRAILER:-}"
SRC="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
DIST="$SRC/web/dist"
DCC_DIR="${DCC_DIR:-$SRC/../dcc-site}"
SITE="${SITE_DIR:-$SRC/../hsj-site}"   # a worktree for the main branch
[ -f "$DIST/index.html" ] || { echo "No build: run (cd web && npm run build) first"; exit 1; }
[ "$(git -C "$SRC" rev-parse --abbrev-ref HEAD)" = source ] || { echo "Run this on the source branch"; exit 1; }

push() { # push <dir> <branch>, retrying network errors
  [ -n "${DRY_RUN:-}" ] && { echo "(dry run) would push $2 from $1"; return 0; }
  for i in 1 2 3 4; do git -C "$1" push -q origin "$2" && return 0; sleep $((i * 2)); done; return 1
}

# 1. source
cd "$SRC"
git add -A -- . ':!.claude'
git diff --cached --quiet || git commit -q -m "$MSG"
push "$SRC" source

# 2. the built site on main
git fetch -q origin main
[ -d "$SITE/.git" ] || [ -f "$SITE/.git" ] || git worktree add -q "$SITE" origin/main --detach
cd "$SITE"
git checkout -q --detach origin/main
find . -mindepth 1 -maxdepth 1 ! -name .git ! -name CNAME ! -name .nojekyll -exec rm -rf {} +
cp -r "$DIST/." .
git add -A
git diff --cached --quiet || git commit -q -m "$MSG"
push "$SITE" HEAD:main
echo "main:   $(git log --oneline -1)"

# 3. the dcc-site mirror (optional)
if [ -d "$DCC_DIR/.git" ]; then
  cd "$DCC_DIR"
  git pull -q --ff-only 2>/dev/null || true
  rm -rf hide-and-seek-japan && cp -r "$DIST" hide-and-seek-japan
  git add hide-and-seek-japan
  git diff --cached --quiet || git commit -q -m "Hide and Seek Japan: $MSG"
  push "$DCC_DIR" "$(git rev-parse --abbrev-ref HEAD)"
  echo "dcc-site: $(git log --oneline -1)"
else
  echo "dcc-site mirror skipped (no clone at $DCC_DIR)"
fi
echo "source: $(git -C "$SRC" log --oneline -1)"
