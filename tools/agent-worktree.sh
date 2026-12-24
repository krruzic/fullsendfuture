#!/usr/bin/env bash
# Per-agent git worktrees (AGENTS.md "Working alongside other agents"): each agent works in
# ~/Projects/rushbattle-wt/<name> on branch wt/<name> with its own vite dev server (a free port in 5240-5269), so
# nobody's half-done edits reload another agent's capture page or turn its `pnpm check` red. The main tree and :5230
# stay the owner's playtest server on master.
#   tools/agent-worktree.sh new <name>      create the worktree from master, install, start its dev server
#   tools/agent-worktree.sh dev [name]      (re)start the dev server; prints the url
#   tools/agent-worktree.sh stop [name]     stop the dev server
#   tools/agent-worktree.sh sync [name]     rebase the branch onto master
#   tools/agent-worktree.sh finish [name]   rebase onto master, pnpm check, fast-forward master, remove the worktree
#   tools/agent-worktree.sh list            worktrees, branches, ports, commits ahead of master, dirty files
#   tools/agent-worktree.sh clean           remove worktrees that are clean and fully merged into master
# [name] defaults to the worktree the command is run from. `<name>` alone means `new <name>`.
# Shared across worktrees: the pnpm store (install is offline, hard links), ref/ (symlink), the bake cache and the
# capture-build cache (~/.cache/rushbattle, content addressed: tools/lib/). runs/ is per worktree.
set -euo pipefail

MAIN="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && git rev-parse --path-format=absolute --git-common-dir)"
MAIN="$(dirname "$MAIN")"
ROOT="${RB_WT_ROOT:-$(dirname "$MAIN")/$(basename "$MAIN")-wt}"
BASE_BRANCH="${RB_WT_BASE:-master}"

die() { echo "agent-worktree: $*" >&2; exit 1; }

here_name() {
  local top
  top="$(git rev-parse --show-toplevel 2>/dev/null || true)"
  case "$top" in "$ROOT"/*) basename "$top" ;; *) echo "" ;; esac
}

need_name() {
  local n="${1:-$(here_name)}"
  [ -n "$n" ] || die "which worktree? (give a name, or run it from inside one)"
  [ -d "$ROOT/$n" ] || die "no worktree $ROOT/$n"
  echo "$n"
}

alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }

free_port() {
  local p
  for p in $(seq 5240 5269); do
    if ! (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null; then echo "$p"; return; fi
  done
  die "no free port in 5240-5269"
}

stop_dev() {
  local d="$ROOT/$1/.agent"
  if alive "$d/dev.pid"; then
    kill "$(cat "$d/dev.pid")" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do alive "$d/dev.pid" || break; sleep 0.2; done
    alive "$d/dev.pid" && kill -9 "$(cat "$d/dev.pid")" 2>/dev/null || true
  fi
  rm -f "$d/dev.pid" "$d/port"
}

start_dev() {
  local n="$1" w="$ROOT/$1" d="$ROOT/$1/.agent" port
  mkdir -p "$d"
  if alive "$d/dev.pid"; then echo "http://localhost:$(cat "$d/port")/  (already running, pid $(cat "$d/dev.pid"))"; return; fi
  port="$(free_port)"
  cd "$w"
  setsid nohup node node_modules/vite/bin/vite.js --port "$port" --strictPort --host >"$d/dev.log" 2>&1 </dev/null &
  echo $! >"$d/dev.pid"
  echo "$port" >"$d/port"
  for _ in $(seq 1 100); do
    if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then echo "http://localhost:$port/  (pid $(cat "$d/dev.pid"), log $d/dev.log)"; return; fi
    alive "$d/dev.pid" || { tail -5 "$d/dev.log" >&2; die "dev server died"; }
    sleep 0.1
  done
  die "dev server did not come up (see $d/dev.log)"
}

cmd_new() {
  local n="$1" w="$ROOT/$1"
  [[ "$n" =~ ^[a-z0-9][a-z0-9._-]*$ ]] || die "name: lower case letters, digits, . _ -"
  [ -e "$w" ] && die "$w exists (tools/agent-worktree.sh dev $n to start its server)"
  mkdir -p "$ROOT"
  # package.json links ../kindling: give the worktrees' parent the same sibling
  [ -e "$ROOT/kindling" ] || ln -s "$(dirname "$MAIN")/kindling" "$ROOT/kindling"
  git -C "$MAIN" worktree add -q "$w" -b "wt/$n" "$BASE_BRANCH"
  [ -e "$MAIN/ref" ] && ln -s "$MAIN/ref" "$w/ref"
  [ -f "$MAIN/.env" ] && cp "$MAIN/.env" "$w/.env"
  mkdir -p "$w/.agent" "$w/runs"
  (cd "$w" && pnpm install --offline --frozen-lockfile --silent) || die "pnpm install --offline failed in $w"
  # the release build's lossless-WebP lightmap cache is keyed by content: share the main tree's
  mkdir -p "$MAIN/node_modules/.cache/lightwebp" "$w/node_modules/.cache"
  ln -sfn "$MAIN/node_modules/.cache/lightwebp" "$w/node_modules/.cache/lightwebp"
  echo "worktree $w (branch wt/$n from $BASE_BRANCH @ $(git -C "$w" rev-parse --short HEAD))"
  start_dev "$n"
  echo "work there: cd $w    when done: tools/agent-worktree.sh finish"
}

cmd_sync() {
  local n="$1" w="$ROOT/$1"
  [ -z "$(git -C "$w" status --porcelain)" ] || die "$w has uncommitted changes: commit them first"
  git -C "$w" -c commit.gpgsign=false rebase "$BASE_BRANCH" || die "rebase onto $BASE_BRANCH stopped: resolve in $w, git rebase --continue, run again"
}

cmd_finish() {
  local n="$1" w="$ROOT/$1"
  cmd_sync "$n"
  if [ "$(git -C "$w" rev-parse HEAD)" != "$(git -C "$MAIN" rev-parse "$BASE_BRANCH")" ]; then
    (cd "$w" && pnpm check ${RB_FINISH_CHECK:-}) || die "pnpm check failed in $w: nothing merged"
    # master may have moved while the check ran
    if ! git -C "$w" merge-base --is-ancestor "$BASE_BRANCH" HEAD; then cmd_finish "$n" "${2:-}"; return; fi
    # fast-forward only: refuses (and changes nothing) when it would overwrite someone's uncommitted file in the main tree
    [ "$(git -C "$MAIN" rev-parse --abbrev-ref HEAD)" = "$BASE_BRANCH" ] || die "main tree is not on $BASE_BRANCH"
    git -C "$MAIN" merge --ff-only -q "wt/$n" ||
      die "could not fast-forward $BASE_BRANCH (uncommitted edits to the same files in $MAIN?): nothing changed there; worktree kept"
    echo "$BASE_BRANCH -> $(git -C "$MAIN" rev-parse --short "$BASE_BRANCH")"
  else
    echo "nothing to merge"
  fi
  [ "${2:-}" = "--keep" ] && return
  stop_dev "$n"
  cd "$MAIN"
  git -C "$MAIN" worktree remove --force "$w"
  git -C "$MAIN" branch -q -d "wt/$n"
  echo "removed $w"
}

cmd_list() {
  local w n
  printf "%-18s %-8s %-7s %-6s %s\n" NAME PORT AHEAD DIRTY PATH
  for w in "$ROOT"/*/; do
    w="${w%/}"
    n="$(basename "$w")"
    [ -f "$w/.git" ] || continue
    local port="-"
    alive "$w/.agent/dev.pid" && port="$(cat "$w/.agent/port")"
    printf "%-18s %-8s %-7s %-6s %s\n" "$n" "$port" \
      "$(git -C "$w" rev-list --count "$BASE_BRANCH"..HEAD)" \
      "$(git -C "$w" status --porcelain | wc -l)" "$w"
  done
}

cmd_clean() {
  # clean <name>: only that worktree. clean --all: every worktree with nothing uncommitted and nothing unmerged
  # (that includes another agent's worktree it has only just created: don't use --all while agents are working).
  local w n only="${1:-}"
  [ -n "$only" ] || die "clean <name> | clean --all"
  for w in "$ROOT"/*/; do
    w="${w%/}"
    n="$(basename "$w")"
    [ -f "$w/.git" ] || continue
    [ "$only" = "--all" ] || [ "$only" = "$n" ] || continue
    if [ -z "$(git -C "$w" status --porcelain)" ] && [ "$(git -C "$w" rev-list --count "$BASE_BRANCH"..HEAD)" = 0 ]; then
      stop_dev "$n"
      git -C "$MAIN" worktree remove --force "$w"
      git -C "$MAIN" branch -q -d "wt/$n" 2>/dev/null || true
      echo "removed $n"
    else
      echo "kept $n (unmerged commits or uncommitted changes)"
    fi
  done
  git -C "$MAIN" worktree prune
}

case "${1:-}" in
  new) [ -n "${2:-}" ] || die "new <name>"; cmd_new "$2" ;;
  dev) n="$(need_name "${2:-}")"; start_dev "$n" ;;
  stop) n="$(need_name "${2:-}")"; stop_dev "$n"; echo "stopped" ;;
  sync) n="$(need_name "${2:-}")"; cmd_sync "$n" ;;
  finish) if [ "${2:-}" = "--keep" ]; then n="$(need_name "")"; cmd_finish "$n" --keep; else n="$(need_name "${2:-}")"; cmd_finish "$n" "${3:-}"; fi ;;
  list) cmd_list ;;
  clean) cmd_clean "${2:-}" ;;
  "" | -h | --help) sed -n '2,15p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' ;;
  *) cmd_new "$1" ;;
esac
