#!/bin/sh
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
bundle="$out/disk/Printman Connect.app"
mkdir -p "$bundle/Contents/MacOS"
cp Info.plist "$bundle/Contents/"
for arch in arm64 amd64; do
  GOOS=darwin GOARCH="$arch" CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o "$out/$arch" .
done
lipo -create "$out/amd64" "$out/arm64" -output "$bundle/Contents/MacOS/PrintmanConnect"
if [ -n "${SIGNING_IDENTITY:-}" ]; then
  codesign --options runtime --timestamp --sign "$SIGNING_IDENTITY" "$bundle"
  codesign --verify --strict "$bundle"
fi
cp ../CONNECT.md "$out/disk/"
hdiutil create -volname "Printman Connect" -srcfolder "$out/disk" -format UDZO "$PWD/Printman-Connect.dmg"
