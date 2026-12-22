#!/bin/sh
# The live Orbit: the folder Orca loads as the development plugin is its own checkout, which moves only when you deploy. Development only.
#
# Why: Orca reloads a development plugin, panel and worker, on every file change in its folder. The main checkout changes all day (each
# merge, and every `bd` call, even --readonly, writes the beads store in .beads/ there, which Orbit's own worker does for every agent
# in an Orbit worktree), so a panel loaded from it reloaded about once a second and lost the person's place. See DEVELOP.md.
#
#   dev/deploy-live.sh [<ref>]                  fast-forward the live checkout to <ref> (default: main) and reload it once
#   dev/deploy-live.sh --switch [--approve <fp>] once: make Orca load the live checkout instead of the main one
#
# ORBIT_LIVE: the live checkout (default: beside the main checkout, its name with -live added), a git worktree of this repo on a detached HEAD. It is made
# on the first run. ORBIT_MAIN: the folder Orca loads now, unloaded by --switch (default: this repo's main checkout).
set -eu

here=$(cd "$(dirname "$0")" && pwd)
common=$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)
MAIN=${ORBIT_MAIN:-$(dirname "$common")}
LIVE=${ORBIT_LIVE:-$(dirname "$common")-live}
STAMP="$LIVE/.orca/live-loaded" # written by --switch: Orca loads $LIVE (the CLI cannot say which folder it loads)

ensure_live() {
  ref=$1
  if [ ! -e "$LIVE" ]; then
    git -C "$MAIN" worktree add --quiet --detach "$LIVE" "$ref"
    echo "made the live checkout $LIVE at $(git -C "$LIVE" rev-parse --short HEAD)"
    return
  fi
  if [ -n "$(git -C "$LIVE" status --porcelain --untracked-files=no)" ]; then
    echo "the live checkout $LIVE has local changes; it only ever moves by this script" >&2
    exit 1
  fi
  to=$(git -C "$LIVE" rev-parse --verify "$ref^{commit}")
  at=$(git -C "$LIVE" rev-parse HEAD)
  if [ "$to" = "$at" ]; then
    echo "live is already at $(git -C "$LIVE" rev-parse --short HEAD)"
    return
  fi
  if ! git -C "$LIVE" merge-base --is-ancestor "$at" "$to"; then
    echo "$ref is not a fast-forward of live ($(git -C "$LIVE" rev-parse --short HEAD)); not moving it" >&2
    exit 1
  fi
  git -C "$LIVE" checkout -q --detach "$to"
  echo "live: $(git -C "$LIVE" rev-parse --short "$at") -> $(git -C "$LIVE" rev-parse --short HEAD)"
}

if [ "${1:-}" = "--switch" ]; then
  shift
  approve=""
  if [ "${1:-}" = "--approve" ]; then approve=${2:?--approve needs the fingerprint}; fi
  ensure_live main
  # the first pass ends in approval_required (exit 3) with the fingerprint; Orbit is gone from the sidebar until the second pass
  [ -n "$approve" ] || echo "unloading $MAIN, then loading $LIVE: Orbit is gone from the sidebar until the load is approved"
  orca plugin dev unload "$MAIN" >/dev/null 2>&1 || true
  set +e
  if [ -n "$approve" ]; then orca plugin dev load "$LIVE" --approve "$approve"; else orca plugin dev load "$LIVE"; fi
  code=$?
  set -e
  if [ $code -eq 3 ]; then
    echo "approve it now: dev/deploy-live.sh --switch --approve <fingerprint above>" >&2
    exit 3
  fi
  [ $code -eq 0 ] || exit $code
  mkdir -p "$LIVE/.orca"
  date -u +%Y-%m-%dT%H:%M:%SZ > "$STAMP"
  echo "Orca now loads the live Orbit from $LIVE; deploy with dev/deploy-live.sh"
  exit 0
fi

ensure_live "${1:-main}"
if [ -f "$STAMP" ]; then
  # `dev reload <dir>` adds a folder Orca does not load, so it runs only when --switch said Orca loads this one
  orca plugin dev reload "$LIVE"
else
  echo "Orca does not load $LIVE yet (no $STAMP): nothing reloaded. Switch once with dev/deploy-live.sh --switch"
fi
