#!/usr/bin/env bash
set -euo pipefail

# Continuous live memory profiler for TRI (or any macOS process name).
# Usage:
#   ./scripts/mem-watch.sh                  # watch TRI every 2s
#   ./scripts/mem-watch.sh 1                # watch TRI every 1s
#   ./scripts/mem-watch.sh 2 /tmp/tri.csv   # also log CSV timeline

INTERVAL="${1:-2}"
CSV_OUT="${2:-}"
PROC_NAME="${TRI_WATCH_PROC:-TRI}"

if [[ -n "$CSV_OUT" ]]; then
  echo "timestamp,pid,footprint_mb,peak_mb,malloc_large_mb,malloc_small_mb,iosurface_mb,iosurface_regions" > "$CSV_OUT"
fi

printf "%-8s  %-6s  %10s  %10s  %12s  %12s  %16s  %8s\n" \
  "TIME" "PID" "FOOTPRINT" "PEAK" "MALLOC_LARGE" "MALLOC_SMALL" "IOSURFACE" "DELTA"
printf "%-8s  %-6s  %10s  %10s  %12s  %12s  %16s  %8s\n" \
  "--------" "------" "----------" "----------" "------------" "------------" "----------------" "--------"

PREV_FP=""

while true; do
  PID="$(pgrep -x "$PROC_NAME" | head -n1 || true)"
  NOW="$(date '+%H:%M:%S')"
  if [[ -z "$PID" ]]; then
    printf "%-8s  %-6s  (waiting for %s...)\n" "$NOW" "-" "$PROC_NAME"
    PREV_FP=""
    sleep "$INTERVAL"
    continue
  fi

  OUT="$(footprint -p "$PID" 2>/dev/null || true)"
  if [[ -z "$OUT" ]]; then
    sleep "$INTERVAL"
    continue
  fi

  PARSED="$(python3 -c '
import re, sys
txt = sys.stdin.read()
def to_mb(val, unit):
    v = float(val)
    u = unit.upper()
    if u == "GB": return v * 1024.0
    if u == "MB": return v
    if u == "KB": return v / 1024.0
    return v / (1024.0 * 1024.0)

def find_aux(key):
    m = re.search(rf"{key}:\s+([0-9.]+)\s*(GB|MB|KB|B)", txt)
    return to_mb(m.group(1), m.group(2)) if m else 0.0

def find_cat(cat):
    m = re.search(rf"^\s*([0-9.]+)\s*(GB|MB|KB|B)\s+[0-9.]+\s*(?:GB|MB|KB|B)\s+[0-9.]+\s*(?:GB|MB|KB|B)\s+(\d+)\s+{re.escape(cat)}\s*$", txt, re.M)
    if m:
        return to_mb(m.group(1), m.group(2)), int(m.group(3))
    return 0.0, 0

fp = find_aux("phys_footprint")
pk = find_aux("phys_footprint_peak")
ml, _ = find_cat("Malloc Large")
ms, _ = find_cat("Malloc Small")
io, io_n = find_cat("IOSurface")
print(f"{fp:.1f} {pk:.1f} {ml:.1f} {ms:.1f} {io:.1f} {io_n}")
' <<< "$OUT")"

  read -r FP PK ML MS IO ION <<< "$PARSED"
  DELTA="  -"
  if [[ -n "$PREV_FP" ]]; then
    DELTA="$(python3 -c "d = $FP - $PREV_FP; print(f'{d:+.1f}M' if abs(d) >= 0.1 else ' 0.0M')")"
  fi
  PREV_FP="$FP"

  printf "%-8s  %-6s  %8.1f M  %8.1f M  %10.1f M  %10.1f M  %7.1f M (%3d)  %8s\n" \
    "$NOW" "$PID" "$FP" "$PK" "$ML" "$MS" "$IO" "$ION" "$DELTA"

  if [[ -n "$CSV_OUT" ]]; then
    echo "$NOW,$PID,$FP,$PK,$ML,$MS,$IO,$ION" >> "$CSV_OUT"
  fi
  sleep "$INTERVAL"
done
