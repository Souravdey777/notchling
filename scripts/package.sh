#!/bin/sh
# Builds dist/Bob the Notchling.app (Apple Silicon) and, with --install, puts it in /Applications.
# Signed for this Mac only (see below), unless BOB_SIGN_IDENTITY names a Developer ID: then hardened runtime,
# and with --dmg plus BOB_NOTARY_PROFILE the disk image is notarized and stapled. See docs/notarization.md.
set -e
cd "$(dirname "$0")/.."
# Bob's voice ships inside: fetch the model into node_modules once (~90 MB), so users download nothing.
M=node_modules/@huggingface/transformers/.cache/onnx-community/Kokoro-82M-v1.0-ONNX/onnx/model_quantized.onnx
[ -f "$M" ] || node -e "import('./server/kokoro.ts').then(async (k) => { k.startKokoro(); while (!k.kokoroReady()) await new Promise((r) => setTimeout(r, 500)); process.exit(0) })" || true   # onnxruntime may crash on exit
[ -f "$M" ] || { echo "couldn't fetch Bob's voice model"; exit 1; }
mkdir -p native/.build && swiftc -O native/hands.swift -o native/.build/bob-hands   # ship the helper built
swiftc -O native/micwatch.swift -o native/.build/bob-micwatch   # and the call detector's mic watcher
npx --yes @electron/packager . "Bob the Notchling" --platform=darwin --arch=arm64 --out=dist --overwrite \
  --icon=assets/icon/bob.icns --app-bundle-id=com.notchling.bob --app-category-type=public.app-category.productivity \
  --extend-info=scripts/Info.extra.plist --no-prune --no-asar \
  --ignore='^/(dist|test|docs|site|videos|\.git|\.claude|rig-work)($|/)' --ignore='\.(log|map)$' \
  --ignore='^/(README\.md|tsconfig\.json|package-lock\.json|\.gitignore|assets/(concept|icon)|scripts/(readme-shots|site-video|package\.sh|icons\.swift|Info\.extra\.plist))($|/)' \
  --ignore='^/node_modules/(\.vitest-cache|electron|@electron-internal|typescript|@typescript|vitest|@vitest|@types|onnxruntime-web)($|/)' \
  --ignore='^/node_modules/onnxruntime-node/bin/napi-v[0-9]+/(linux|win32|darwin/x64)($|/)' \
  --ignore='^/node_modules/@huggingface/transformers/dist/(ort-wasm.*|transformers(\.min)?\.js|transformers\.web.*)$'
# Ships only what runs: Electron's Node runs server/*.ts and Vite serves web/ at runtime, so vite stays; dev tools,
# docs, the site, videos, Intel/Linux/Windows binaries and web-only builds of onnxruntime don't.
# Sign a copy outside this folder: iCloud-synced folders (like Desktop) keep re-adding file metadata, which
# signing refuses. With this Mac's "Bob the Notchling Local" certificate when it's there (one stable identity,
# so macOS keeps Bob's permissions across rebuilds), else ad hoc. Neither opens on other Macs: that needs a
# Developer ID and notarization.
BUILD=$(mktemp -d); APP="$BUILD/Bob the Notchling.app"
ditto --norsrc --noextattr "dist/Bob the Notchling-darwin-arm64/Bob the Notchling.app" "$APP"
xattr -cr "$APP"
ID=$(security find-identity -p codesigning | grep -q '"Bob the Notchling Local"' && echo "Bob the Notchling Local" || echo -)
OPTS=""
if [ -n "$BOB_SIGN_IDENTITY" ]; then ID=$BOB_SIGN_IDENTITY; OPTS="--options runtime --timestamp --entitlements scripts/entitlements.plist"; fi
# --deep skips Resources: sign the helper and every native addon/library there first, then the app.
find "$APP/Contents/Resources/app" -type f \( -name '*.node' -o -name '*.dylib' -o -path '*/native/.build/bob-hands' -o -path '*/native/.build/bob-micwatch' \) \
  -exec codesign --force $OPTS --sign "$ID" {} \;
codesign --force --deep $OPTS --sign "$ID" "$APP"
codesign --verify --deep --strict "$APP"
echo "Signed with: $ID"
if [ "$1" = "--install" ] || [ "$2" = "--install" ]; then
  osascript -e 'quit app "Bob the Notchling"' 2>/dev/null || true
  rm -rf "/Applications/Bob the Notchling.app"
  ditto --norsrc --noextattr "$APP" "/Applications/Bob the Notchling.app"
  echo "Installed: /Applications/Bob the Notchling.app"
fi
if [ "$1" = "--dmg" ] || [ "$2" = "--dmg" ]; then
  # Drag-to-install disk image: the app next to a link to /Applications.
  STAGE=$(mktemp -d); ditto --norsrc --noextattr "$APP" "$STAGE/Bob the Notchling.app"; ln -s /Applications "$STAGE/Applications"
  VERSION=$(node -p "require('./package.json').version")
  rm -f "dist/Bob-the-Notchling-$VERSION-arm64.dmg"
  hdiutil create -volname "Bob the Notchling" -srcfolder "$STAGE" -fs HFS+ -format ULMO -ov "dist/Bob-the-Notchling-$VERSION-arm64.dmg" >/dev/null
  rm -rf "$STAGE"
  if [ -n "$BOB_SIGN_IDENTITY" ] && [ -n "$BOB_NOTARY_PROFILE" ]; then
    DMG="dist/Bob-the-Notchling-$VERSION-arm64.dmg"
    codesign --force --timestamp --sign "$ID" "$DMG"
    xcrun notarytool submit "$DMG" --keychain-profile "$BOB_NOTARY_PROFILE" --wait
    xcrun stapler staple "$DMG"
    spctl --assess --type open --context context:primary-signature -v "$DMG"
  fi
  echo "DMG: dist/Bob-the-Notchling-$VERSION-arm64.dmg"
fi
