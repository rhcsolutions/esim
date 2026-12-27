#!/usr/bin/env bash
# Two-way sync of this folder with GitHub, every 15 minutes, run by pm2 as
# "esim-sync" (ecosystem.config.js). One round: commit local edits, merge
# origin/main, push. It never restarts the app: a deploy stays a decision.
#
# The repository is public, so local edits are committed only when
#   - nobody touched them in the last 5 minutes (not half-way through a change),
#   - they hold no stored secret and nothing that looks like a key,
#   - the type check and the tests pass.
# Otherwise the round stops and says why (pm2 logs esim-sync); the next one tries again.
#
#   scripts/auto-sync.sh          keep going, a round every 15 minutes
#   scripts/auto-sync.sh --once   one round
set -uo pipefail
export GIT_TERMINAL_PROMPT=0
cd "$(dirname "$0")/.." || exit 1

if [ "${1:-}" != "--once" ]; then
  # Each round is a new process, so an edited script is picked up.
  while :; do bash scripts/auto-sync.sh --once; sleep 900; done
fi

say() { echo "$(date '+%F %T') $*"; }
stop() { say "$*"; exit 1; }

exec 9>"$(git rev-parse --git-dir)/auto-sync.lock"
flock -n 9 || stop "another round is still running"

[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || stop "not on main: skipped"
[ ! -e .git/MERGE_HEAD ] && [ ! -d .git/rebase-merge ] && [ ! -d .git/rebase-apply ] || stop "a merge or rebase is in progress: finish it by hand"

if [ -n "$(git status --porcelain)" ]; then
  while IFS= read -r -d '' f; do
    [ -n "$(find "$f" -maxdepth 0 -mmin -5 2>/dev/null)" ] && { say "$f was edited just now: waiting"; exit 0; }
  done < <(git ls-files -z --modified --others --exclude-standard)

  git add -A || stop "git add failed"
  # From here on, a refused round leaves the edits in place and nothing staged.
  refuse() { git reset -q; stop "NOT committed: $*"; }
  git diff --cached | node scripts/find-secrets.mjs || refuse "a possible secret, or the secret check failed (see above)"
  out=$(npm run --silent typecheck 2>&1) || refuse "the type check fails: $(tail -5 <<<"$out")"
  out=$(npm test --silent 2>&1) || refuse "the tests fail: $(grep -m5 '✖' <<<"$out")"
  if ! git diff --cached --quiet; then
    files=$(git diff --cached --name-only)
    git commit -q -m "Auto-commit: $(wc -l <<<"$files") file(s) changed on the server" -m "$files" || refuse "git commit failed"
    say "committed $(git rev-parse --short HEAD): $(tr '\n' ' ' <<<"$files")"
  fi
fi

git fetch -q origin main || stop "could not read from GitHub"
if [ "$(git rev-list --count HEAD..origin/main)" -gt 0 ]; then
  git merge -q --no-edit origin/main || { git merge --abort; stop "GitHub and this server changed the same lines: merge by hand, nothing was pushed"; }
  say "merged from GitHub, now at $(git rev-parse --short HEAD). Restart esim.heimman.com to put it live"
fi
if [ "$(git rev-list --count origin/main..HEAD)" -gt 0 ]; then
  git push -q origin HEAD:refs/heads/main || stop "push failed: the commits stay here until the next round"
  say "pushed $(git rev-parse --short HEAD)"
fi
