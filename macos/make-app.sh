#!/bin/sh
# Build Txted.app: a small macOS wrapper so files can be opened from Finder
# (right-click > Open With > Txted, or drop a file on the app).
# The app only runs "node bin/txted.js <file>"; all logic stays in the project.
#
# Usage: macos/make-app.sh [destination folder]   (default: ~/Applications)
# Rebuild after moving the project folder or changing the Node installation,
# because both paths are written into the app.

set -eu

[ "$(uname)" = "Darwin" ] || { echo "make-app.sh: macOS only" >&2; exit 1; }
NODE="$(command -v node)" || { echo "make-app.sh: node not found on PATH" >&2; exit 1; }

PROJECT="$(cd "$(dirname "$0")/.." && pwd -P)"
DEST="${1:-$HOME/Applications}"
APP="$DEST/Txted.app"
mkdir -p "$DEST"

# Finder starts apps with a minimal PATH, hence the absolute path to node.
osacompile -o "$APP" <<EOF
on open theFiles
	repeat with aFile in theFiles
		try
			do shell script quoted form of "$NODE" & " " & quoted form of "$PROJECT/bin/txted.js" & " " & quoted form of POSIX path of aFile
		on error errorText
			display alert "Txted could not open the file" message errorText as critical
		end try
	end repeat
end open

on run
	display dialog "Open a Markdown or LaTeX file with Txted: right-click the file in Finder, then Open With > Txted." buttons {"OK"} default button "OK" with title "Txted"
end run
EOF

# Declare the file kinds so that Finder lists Txted under "Open With".
PLIST="$APP/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string "local.txted" "$PLIST"
plutil -replace CFBundleName -string "Txted" "$PLIST"
plutil -replace CFBundleDocumentTypes -json '[{
  "CFBundleTypeName": "Text document",
  "CFBundleTypeRole": "Editor",
  "LSHandlerRank": "Alternate",
  "CFBundleTypeExtensions": ["md", "markdown", "qmd", "txt", "tex", "bib", "sty", "cls"]
}]' "$PLIST"

# The edit above invalidates the signature osacompile made; sign again (ad hoc).
codesign --force --deep --sign - "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP"

echo "Built $APP"
echo "In Finder: right-click a .md or .tex file > Open With > Txted."
