#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.cargo/bin:$HOME/.nsh/bin:$HOME/.local/bin:$PATH"
cd "$ROOT_DIR"

echo "==> [1/4] Static cross-platform invariants"
if grep -qE '"/tmp"|"/private/tmp"|"/var/folders"|"/private/var/folders"' nsh.json; then
  echo "FAIL: Unix-only paths found in nsh.json capabilities.fs.read"
  exit 1
fi
if grep -q 'fn CGDisplayCreateImage(' ext/vonono-native/src/lib.rs; then
  echo "FAIL: Obsoleted direct CGDisplayCreateImage extern found in lib.rs"
  exit 1
fi
echo "OK: static invariants passed"

echo "==> [2/4] Rust unit & golden tests (warnings denied)"
RUSTFLAGS="-D warnings" cargo test --manifest-path ext/vonono-native/Cargo.toml

echo "==> [3/4] NSH typecheck & manifest verification (JSON)"
CHECK_JSON="$(nsh check --format json 2>/dev/null || true)"
echo "$CHECK_JSON"
python3 - "$CHECK_JSON" <<'PY'
import json, sys
data = json.loads(sys.argv[1])
if not data.get("ok") or data.get("errors", 1) != 0:
    print("FAIL: nsh check reported errors")
    sys.exit(1)
fs_warns = [d for d in data.get("diagnostics", []) if d.get("code") == "nsh-fs-root"]
if fs_warns:
    print("FAIL: nsh-fs-root cross-platform warnings present:", fs_warns)
    sys.exit(1)
print("OK: nsh check passed (0 errors, 0 nsh-fs-root warnings)")
PY

echo "==> [4/4] Full NSH headless UI + Rust test suite"
nsh test
echo "OK: all TRI verification invariants passed!"
