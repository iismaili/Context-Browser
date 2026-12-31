#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
profile=$(mktemp -d)
export XDG_CONFIG_HOME="$profile"
export CONTEXT_BROWSER_SERVICES=off
export CONTEXT_BROWSER_SEARXNG_ORIGIN=http://127.0.0.1:8888
# Keep the packaged application's answer service and cache separate.
export CONTEXT_AI_PORT="${CONTEXT_AI_PORT:-11529}"
export CONTEXT_AI_ANSWER_PORT=18767
export CONTEXT_AI_CACHE="$profile/answers"
export CONTEXT_BROWSER_ANSWERS_ORIGIN="http://127.0.0.1:$CONTEXT_AI_ANSWER_PORT"
python3 -B engine/evaluation/answer_pages.py &
worker=$!
trap 'kill "$worker" 2>/dev/null || true' EXIT
sleep 1
kill -0 "$worker"
curl -fsS "$CONTEXT_BROWSER_ANSWERS_ORIGIN/health" | grep -q 'true' || {
  echo "Önce kurulu Context Browser uygulamasını açıp modelin hazır olmasını bekleyin." >&2
  exit 1
}
./node_modules/.bin/electron --user-data-dir="$profile" .
