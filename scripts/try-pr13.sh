#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Keep the preview profile and answer cache separate from the installed browser.
profile="${XDG_CONFIG_HOME:-$HOME/.config}/context-browser-preview"
export CONTEXT_BROWSER_PREVIEW=1
exec ./node_modules/.bin/electron --user-data-dir="$profile" .
