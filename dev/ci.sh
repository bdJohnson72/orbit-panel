#!/usr/bin/env bash
# Every check a push must pass, in one command: CI runs this file (.github/workflows/ci.yml), and so can you.
#
#   dev/ci.sh        # needs `orca`, node 22.6 or newer, and a global `typescript`
#
# A test that skips itself still leaves the suite green, so this fails on any skip but one: the suite's own tsc test finds
# TypeScript only in npx's cache under HOME, which a fresh machine does not have, so tsc runs here first. The personal-words list is
# private to its author's machine, and its test passes without a word when there is no list, so this says that the check was skipped.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

log=$(mktemp)
trap 'rm -f "$log"' EXIT

echo "== orca plugin validate"
orca plugin validate .

echo "== tsc"
orca plugin types .
tsc --version
tsc -p . --noEmit

echo "== orca plugin test"
orca plugin test . 2>&1 | tee "$log"

echo "== skipped tests"
skips=$(grep -E '# SKIP' "$log" || true)
bad=$(printf '%s\n' "$skips" | grep -vE '# SKIP no TypeScript compiler available|^$' || true)
if [ -n "$bad" ]; then
  echo "FAILED: these tests must run here, not skip:" >&2
  printf '%s\n' "$bad" >&2
  exit 1
fi
[ -n "$skips" ] || echo "none"
case $skips in *'no TypeScript compiler'*) echo "covered: the tsc test skipped itself; tsc ran above" ;; esac
[ -f test/personal-words.local.txt ] || echo "SKIPPED: the personal-words check (no list on this machine; the generic rules ran)"

echo "== orca plugin check"
orca plugin check .

echo "== all checks passed"
