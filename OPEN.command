#!/bin/bash
export PATH="$HOME/.local/bin:/opt/homebrew/opt/python@3.12/libexec/bin:/usr/local/opt/python@3.12/libexec/bin:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:$PATH"
cd "$(dirname "$0")" || exit 1
need() { command -v "$1" >/dev/null 2>&1 || { echo; echo "  '$1' is not installed. Open Terminal and run:  brew install $2"; echo "  (no Homebrew? get it from https://brew.sh)"; read -n 1 -s -r -p "  Press any key to close"; exit 1; }; }
later() { ( sleep "${2:-2}"; open "$1" ) >/dev/null 2>&1 & }
need node node
SMART=""
if command -v python3 >/dev/null 2>&1; then
  [ -x .venv/bin/python ] || python3 -m venv .venv
  if [ ! -f .venv/.deps-ok ]; then .venv/bin/python -m pip install -q -r requirements.txt && touch .venv/.deps-ok; fi
  if [ -f .venv/.deps-ok ]; then .venv/bin/python ml/service.py & SMART=$!; echo "Smart layer starting (ML forecasts appear in ~10 s)"; fi
fi
trap '[ -n "$SMART" ] && kill $SMART 2>/dev/null' EXIT
later http://127.0.0.1:7720/ 2
echo "Running at http://127.0.0.1:7720   (close this window to stop)"
node server.js
