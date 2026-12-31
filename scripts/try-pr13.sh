#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
profile=$(mktemp -d)
export XDG_CONFIG_HOME="$profile"
export CONTEXT_BROWSER_SERVICES=off
export CONTEXT_BROWSER_SEARXNG_ORIGIN=http://127.0.0.1:8888
export CONTEXT_BROWSER_ANSWERS_ORIGIN=http://127.0.0.1:8767
exec ./node_modules/.bin/electron --user-data-dir="$profile" .
