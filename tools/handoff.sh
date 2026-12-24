#!/usr/bin/env bash
# docs/handoff/<topic>.md: one handoff file per agent / topic (docs/handoff/README.md).
#   tools/handoff.sh               the index: topic, last commit that touched it, its latest line
#   tools/handoff.sh new <topic>   start a file
#   tools/handoff.sh <topic>       print one
set -euo pipefail
cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.."
D=docs/handoff
case "${1:-}" in
  "")
    for f in "$D"/*.md; do
      t="$(basename "$f" .md)"
      [ "$t" = README ] && continue
      when="$(git log -1 --format=%cd --date=format:'%m-%d %H:%M' -- "$f" 2>/dev/null || true)"
      [ -n "$(git status --porcelain -- "$f")" ] && when="uncommitted"
      last="$(grep -E '^- [0-9]{4}-' "$f" | tail -1 | cut -c1-110 || true)"
      printf "%-22s %-12s %s\n" "$t" "${when:-new}" "${last:-$(sed -n 1p "$f" | cut -c1-110)}"
    done
    ;;
  new)
    t="${2:?tools/handoff.sh new <topic>}"
    f="$D/$t.md"
    [ -e "$f" ] && { echo "$f exists" >&2; exit 1; }
    printf "# %s\n\nOwner: (agent / lane). Files I'm editing: ...\n\n- %s: started.\n" "$t" "$(date +%F)" >"$f"
    echo "$f"
    ;;
  *) cat "$D/$1.md" ;;
esac
