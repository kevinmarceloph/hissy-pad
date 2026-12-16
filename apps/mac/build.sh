#!/bin/bash
# Builds HissyPad.app into apps/mac/build: the web app (apps/web/dist) inside a small Swift
# shell, signed with the Developer ID certificate in the keychain (ad hoc without one).
#
# The web app inside is the live site's build by default: what a browser gets, with the
# hosted Supabase keys. A build from this checkout takes its keys from apps/web/.env.local,
# which may point at the local Supabase stack, and such an app syncs with nothing on
# another Mac (2026-12-03: "Send link" said "Load failed" there).
#
#   apps/mac/build.sh             build
#   apps/mac/build.sh --install   build, then copy to /Applications and open it
#   apps/mac/build.sh --local-web build the web app from this checkout instead (to try a change)
#   apps/mac/build.sh --no-web    the same, reusing apps/web/dist as it is
#   apps/mac/build.sh --notarize  also have Apple notarize it, and leave build/HissyPad.zip for other Macs
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
app="$here/build/HissyPad.app"
install=0
web=live
notarize=0
for arg in "$@"; do
  case "$arg" in
    --install) install=1 ;;
    --local-web) web=local ;;
    --no-web) web=dist ;;
    --notarize) notarize=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

webdir="$here/build/web"
rm -rf "$webdir"
mkdir -p "$here/build"
if [ "$web" = live ]; then
  site="$(/usr/libexec/PlistBuddy -c 'Print :HissyPadSite' "$here/Info.plist")"
  mkdir -p "$webdir"
  curl -fsS "$site/files.json" -o "$webdir/files.json"
  python3 -c 'import json, sys; print("\n".join(json.load(open(sys.argv[1]))["files"]))' "$webdir/files.json" | while IFS= read -r file; do
    case "$file" in /*|*..*|"") echo "files.json names a path outside the build: $file" >&2; exit 1 ;; esac
    mkdir -p "$webdir/$(dirname "$file")"
    curl -fsS "$site/$file" -o "$webdir/$file"
  done
  [ -f "$webdir/index.html" ] || { echo "$site gave no index.html" >&2; exit 1; }
  echo "Web app: the live build from $site"
else
  if [ "$web" = local ]; then
    (cd "$repo" && pnpm --filter @hissypad/web build)
  fi
  [ -f "$repo/apps/web/dist/files.json" ] || { echo "apps/web/dist has no files.json: build the web app first" >&2; exit 1; }
  cp -R "$repo/apps/web/dist" "$webdir"
  echo "Web app: built from this checkout"
fi
# A build that talks to the local Supabase stack works on this Mac only, and only while
# the stack runs.
localstack=0
if grep -rqE 'https?://(127\.0\.0\.1|localhost):544[0-9]{2}' "$webdir"; then
  localstack=1
  echo "WARNING: this web build points at the local Supabase stack (apps/web/.env.local). Not for another Mac." >&2
fi

(cd "$here" && swift build -c release)

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$here/Info.plist" "$app/Contents/Info.plist"
cp "$here/.build/release/HissyPad" "$app/Contents/MacOS/HissyPad"
cp -R "$webdir" "$app/Contents/Resources/web"
# The service worker's files are for browsers.
rm -f "$app/Contents/Resources/web/sw.js" "$app/Contents/Resources/web"/workbox-*.js "$app/Contents/Resources/web/registerSW.js"

# The icon: the web app's 512px one on the rounded tile macOS icons sit on.
icons="$here/build/AppIcon.iconset"
rm -rf "$icons"
mkdir -p "$icons"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$repo/apps/web/public/icons/icon-512.png" --out "$icons/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  [ "$double" -le 512 ] && sips -z "$double" "$double" "$repo/apps/web/public/icons/icon-512.png" --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/AppIcon.icns"
rm -rf "$icons"

# Signing: with the Developer ID Application certificate when this Mac's keychain has one
# (hardened runtime and a timestamp, which notarization asks for), else ad hoc, which runs on
# this Mac only.
identity="$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)"
if [ -n "$identity" ]; then
  codesign --force --options runtime --timestamp --sign "$identity" "$app"
  codesign --verify --strict "$app"
  echo "Signed as $identity"
else
  codesign --force --sign - "$app" >/dev/null 2>&1
  echo "Signed ad hoc: no Developer ID Application certificate in the keychain"
fi

# Notarizing: Apple checks the app and the ticket is stapled to it, so another Mac opens it
# with no warning. It needs the credentials saved once under the profile named below:
#   xcrun notarytool store-credentials hissypad-notary --apple-id <id> --team-id <team> --password <app-specific password>
if [ "$notarize" = 1 ]; then
  [ -n "$identity" ] || { echo "--notarize needs a Developer ID Application certificate" >&2; exit 1; }
  [ "$localstack" = 0 ] || { echo "--notarize is for other Macs, and this build points at the local Supabase stack" >&2; exit 1; }
  zip="$here/build/HissyPad.zip"
  rm -f "$zip"
  ditto -c -k --keepParent "$app" "$zip"
  xcrun notarytool submit "$zip" --keychain-profile hissypad-notary --wait
  xcrun stapler staple "$app"
  # The zip to hand to another Mac holds the stapled app.
  rm -f "$zip"
  ditto -c -k --keepParent "$app" "$zip"
  echo "Notarized: $zip"
fi
echo "Built $app"

if [ "$install" = 1 ]; then
  # The app under the identifier of before 2026-12-13 too: it holds the data the new one carries over.
  for id in com.hissypad.mac ph.marcelo.hissypad.mac; do
    osascript -e "tell application id \"$id\" to quit" >/dev/null 2>&1 || true
  done
  sleep 1
  rm -rf /Applications/HissyPad.app
  cp -R "$app" /Applications/HissyPad.app
  open /Applications/HissyPad.app
  echo "Installed /Applications/HissyPad.app"
fi
