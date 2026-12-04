#!/bin/sh
# The install step for Txted.app, run by "npm ci" and "npm install" (the
# prepare script): on macOS, build the app for this folder, so files open
# from Finder without a step of their own. Every install rebuilds it, so the
# paths written into the app follow a moved folder or a new Node.
#
# Only a git clone gets the app. A worktree (.git is a file) or a copy without
# git is a working copy for a change or a release check (AGENTS.md): building
# there would point the app at a folder that is soon removed.

set -eu

[ "$(uname)" = "Darwin" ] || exit 0

PROJECT="$(cd "$(dirname "$0")/.." && pwd -P)"
if [ ! -d "$PROJECT/.git" ]; then
  echo "Txted.app left as it is: $PROJECT is a worktree or a copy, not a git clone. To open files from Finder with this copy: macos/make-app.sh"
  exit 0
fi
exec sh "$PROJECT/macos/make-app.sh"
