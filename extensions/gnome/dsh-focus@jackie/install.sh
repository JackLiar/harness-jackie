#!/usr/bin/env bash
# Install the DSH Focus GNOME Shell extension into the current user's extension
# directory and add it to the enabled-extensions list. No root needed.
#
# GNOME Shell 45+ loads ES-module extensions; 42-44 use the legacy CommonJS
# variant (`extension-legacy.js` + `metadata-legacy.json`). The script picks the
# matching pair from the running Shell's version. Set DSH_FOCUS_SHELL_VERSION to
# override the detection, for example when `gnome-shell` is not on PATH.
set -euo pipefail

uuid="dsh-focus@jackie"
src="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}"
extensions_dir="$data_dir/gnome-shell/extensions"
dest="$extensions_dir/$uuid"

if ! command -v gsettings >/dev/null 2>&1; then
  echo "error: gsettings is required (GNOME desktop)" >&2
  exit 1
fi

shell_version="${DSH_FOCUS_SHELL_VERSION:-}"
if [ -z "$shell_version" ] && command -v gnome-shell >/dev/null 2>&1; then
  shell_version="$(gnome-shell --version 2>/dev/null | grep -oE '[0-9]+' | head -n 1 || true)"
fi
if ! [[ "$shell_version" =~ ^[0-9]+$ ]]; then
  shell_version=""
fi

if [ -n "$shell_version" ] && [ "$shell_version" -lt 45 ]; then
  variant="legacy"
  metadata_src="$src/metadata-legacy.json"
  extension_src="$src/extension-legacy.js"
else
  variant="modern"
  metadata_src="$src/metadata.json"
  extension_src="$src/extension.js"
fi

if [ -z "$shell_version" ]; then
  echo "warning: could not detect the GNOME Shell version; installing the 45+ build." >&2
  echo "warning: on GNOME 42-44 rerun with DSH_FOCUS_SHELL_VERSION=42" >&2
elif [ "$shell_version" -lt 42 ] || [ "$shell_version" -gt 48 ]; then
  echo "warning: GNOME Shell $shell_version is outside the declared 42-48 range;" >&2
  echo "warning: the Shell may refuse to load the extension." >&2
fi

for file in "$metadata_src" "$extension_src"; do
  if [ ! -f "$file" ]; then
    echo "error: missing $file" >&2
    exit 1
  fi
done

mkdir -p "$extensions_dir"
rm -rf -- "$dest"
mkdir -p -- "$dest"
cp -- "$metadata_src" "$dest/metadata.json"
cp -- "$extension_src" "$dest/extension.js"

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
if uuid not in items:
    items.append(uuid)
print(repr(items))
PY
)"
gsettings set org.gnome.shell enabled-extensions "$merged"

echo "Installed $uuid ($variant variant, GNOME Shell ${shell_version:-unknown}) to $dest"
echo "  metadata.json  <- $(basename -- "$metadata_src")"
echo "  extension.js   <- $(basename -- "$extension_src")"
echo
echo "GNOME scans extension directories only when the Shell starts."
echo "Log out and back in once (on Wayland), then start DSH again."
echo "Until then, clicking a DSH notification keeps using xdg-open (new tab)."
echo
echo "After logging in, verify with:"
echo "  gdbus introspect --session --dest org.jackie.DshFocus --object-path /org/jackie/DshFocus"
echo "  gdbus call --session --dest org.jackie.DshFocus --object-path /org/jackie/DshFocus --method org.jackie.DshFocus.Ping"
echo
echo "If it is not active, inspect it with: gnome-extensions info $uuid"
