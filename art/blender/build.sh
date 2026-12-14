#!/usr/bin/env bash
# Builds the office-look models and pictures with Blender, headless, into web/public/assets/office-look/.
# Run it with `pnpm art`. Set BLENDER to use a Blender other than the standard macOS application.
set -euo pipefail

cd "$(dirname "$0")/../.."

BLENDER=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
if [ ! -x "$BLENDER" ]; then
  echo "Blender not found: set BLENDER to the Blender executable" >&2
  exit 1
fi

OUT=web/public/assets/office-look
for s in tower.py base.py props.py windows.py trees.py cars.py interior.py island.py; do
  s="art/blender/$s"
  [ -f "$s" ] || continue
  # --python-exit-code makes a Python error in the script fail the build instead of being printed and ignored.
  "$BLENDER" -b --factory-startup --python-exit-code 1 --python "$s" -- "$OUT"
done
