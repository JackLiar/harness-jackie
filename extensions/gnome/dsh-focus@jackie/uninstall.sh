#!/usr/bin/env bash
# Remove the DSH Focus GNOME Shell extension and its enabled-extensions entry.
set -euo pipefail

uuid="dsh-focus@jackie"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}"
dest="$data_dir/gnome-shell/extensions/$uuid"

if command -v gnome-extensions >/dev/null 2>&1; then
  gnome-extensions disable "$uuid" >/dev/null 2>&1 || true
fi

rm -rf -- "$dest"

if command -v gsettings >/dev/null 2>&1; then
  current="$(gsettings get org.gnome.shell enabled-extensions)"
  merged="$(python3 - "$uuid" "$current" <<'PY'
import ast
import sys

uuid = sys.argv[1]
current = sys.argv[2].strip()
if current.startswith('@as '):
    current = current[len('@as '):]
try:
    items = ast.literal_eval(current) if current else []
except (SyntaxError, ValueError):
    items = []
if not isinstance(items, list):
    items = []
items = [item for item in items if item != uuid]
print(repr(items))
PY
)"
  gsettings set org.gnome.shell enabled-extensions "$merged"
fi

echo "Removed $uuid."
echo "Log out and back in (or restart the Shell) to unload it from a running session."
