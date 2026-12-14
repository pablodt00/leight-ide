#!/usr/bin/env bash
# Memory (PSS) and CPU of the running Leight app, agents excluded.
# Counts only processes whose executable is Leight's own Electron
# (this checkout's node_modules/electron or an installed leight-ide).
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
pids=""
for d in /proc/[0-9]*; do
  exe=$(readlink "$d/exe" 2>/dev/null || true)
  case "$exe" in "$repo"/node_modules/electron/dist/electron|*/leight-ide) pids="$pids ${d#/proc/}";; esac
done
[ -n "$pids" ] || { echo "Leight is not running"; exit 1; }
total=0
for p in $pids; do
  kb=$(awk '/^Pss:/{print $2}' "/proc/$p/smaps_rollup" 2>/dev/null || echo 0)
  total=$((total + kb))
  [ -z "${VERBOSE:-}" ] || echo "  $((kb / 1024)) MB  $(tr '\0' ' ' < /proc/$p/cmdline | grep -oE -- '--type=[a-z-]+' || echo main)"
done
echo "processes: $(echo $pids | wc -w)"
echo "memory PSS: $((total / 1024)) MB (budget: 300 MB with 3 sessions)"
echo "cpu over 5 s, summed (budget: about 0% idle):"
top -b -n 2 -d 5 -p "$(echo $pids | tr ' ' ',')" | awk '/^ *[0-9]+ /{c[$1]=$9} END{s=0; for(k in c) s+=c[k]; print "  " s "%"}'
