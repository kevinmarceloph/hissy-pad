#!/bin/sh
# Packs the extension for the Chrome Web Store: the files the browser loads and nothing
# else (no README, no types, no store pictures), at the zip's top level.
# Answers with apps/chrome/build/hissypad-chrome-<version>.zip.
set -e
cd "$(dirname "$0")"
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json)
out="build/hissypad-chrome-$version.zip"
mkdir -p build
rm -f "$out"
zip -q -X "$out" manifest.json background.js popup.html popup.js options.html options.js done.js link.js icons/icon-16.png icons/icon-32.png icons/icon-48.png icons/icon-128.png
echo "$PWD/$out"
unzip -l "$out"
