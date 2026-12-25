#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-8090}"
export TOURIST_DIR="${TOURIST_DIR:-$ROOT/guest}"
cd "$ROOT/server"
exec node index.js
