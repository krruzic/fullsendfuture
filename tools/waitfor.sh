#!/usr/bin/env bash
# Wait for a background job without guessing a sleep (AGENTS.md "Working alongside other agents"): returns the moment
# the job ends or says its line.
#   tools/waitfor.sh <pid | pidfile> [--timeout=SECS]            until that process exits
#   tools/waitfor.sh <logfile> <regex> [--timeout=SECS]          until a line of the log matches (prints the line);
#                                                                with --pid=<pid|pidfile> also stops when the job dies
# Exit 0: it happened; 1: the job died without the line; 124: timeout (default 1800 s). Prints how long it waited.
# Better still, start the job with your shell tool's background mode: you are told when it finishes.
set -u
timeout=1800 pid="" args=()
for a in "$@"; do
  case "$a" in
    --timeout=*) timeout="${a#*=}" ;;
    --pid=*) pid="${a#*=}" ;;
    -h | --help) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) args+=("$a") ;;
  esac
done
[ "${#args[@]}" -ge 1 ] || { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
pid_of() { if [ -f "$1" ]; then tr -d '[:space:]' <"$1"; else echo "$1"; fi; }
t0=$SECONDS
deadline=$((SECONDS + timeout))
said() { echo "waited $((SECONDS - t0)) s" >&2; }

if [ "${#args[@]}" = 1 ]; then
  p="$(pid_of "${args[0]}")"
  [[ "$p" =~ ^[0-9]+$ ]] || { echo "waitfor: ${args[0]} is neither a pid nor a pid file" >&2; exit 2; }
  while kill -0 "$p" 2>/dev/null; do
    [ "$SECONDS" -ge "$deadline" ] && { echo "waitfor: pid $p still running after $timeout s" >&2; exit 124; }
    sleep 0.25
  done
  said
  exit 0
fi

log="${args[0]}" re="${args[1]}"
[ -n "$pid" ] && pid="$(pid_of "$pid")"
seen=0
while :; do
  if [ -f "$log" ]; then
    # only the lines added since the last look
    size=$(stat -c %s "$log")
    if [ "$size" -gt "$seen" ]; then
      if line="$(tail -c "+$((seen + 1))" "$log" | grep -a -m1 -E -- "$re")"; then echo "$line"; said; exit 0; fi
      seen=$size
    elif [ "$size" -lt "$seen" ]; then
      seen=0
    fi
  fi
  if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
    # one last look: the job may have written the line as it exited
    if [ -f "$log" ] && line="$(grep -a -m1 -E -- "$re" "$log")"; then echo "$line"; said; exit 0; fi
    echo "waitfor: pid $pid ended without /$re/ in $log" >&2
    tail -3 "$log" >&2 2>/dev/null
    exit 1
  fi
  [ "$SECONDS" -ge "$deadline" ] && { echo "waitfor: no /$re/ in $log after $timeout s" >&2; exit 124; }
  sleep 0.25
done
