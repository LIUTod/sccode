#!/bin/bash
# Installs sccode on a Mac with one line, without the question macOS asks of an app that is not notarized (curl sets no
# quarantine mark):
#   curl -fsSL https://github.com/LIUTod/sccode/releases/latest/download/install-mac.sh | bash
# It goes into Applications (the person's own when the shared one cannot be written), in place of an earlier version,
# SC CODE included, and is opened. Sessions and settings are elsewhere and stay.
#   SCCODE_DMG=<file>         a disk image that is already here
#   SCCODE_INSTALL_DIR=<dir>  another folder; nothing that runs is asked to quit then
#   SCCODE_NO_OPEN=1          not opened afterwards
set -euo pipefail

ID=com.scream.desktop
RELEASES=https://github.com/LIUTod/sccode/releases
fail() { echo "sccode: $*" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || fail "this is for macOS; for Windows and Linux: $RELEASES/latest"
case "$(uname -m)" in arm64) end=MAC ;; *) end=MAC-INTEL ;; esac

work=$(mktemp -d)
trap 'hdiutil detach -quiet "$work/image" 2>/dev/null || true; rm -rf "$work"' EXIT

dmg=${SCCODE_DMG:-}
if [ -z "$dmg" ]; then
  # The page of the latest release says its version.
  page=$(curl -fsSLI --retry 3 -o /dev/null -w '%{url_effective}' "$RELEASES/latest") || fail "GitHub cannot be reached: $RELEASES"
  version=${page##*/v}
  dmg="$work/sccode.dmg"
  echo "Downloading sccode $version..."
  curl -fL --retry 3 --progress-bar -o "$dmg" "$RELEASES/download/v$version/SCCODE-V$version-$end.dmg" || fail "the download did not finish"
fi

mkdir "$work/image"
hdiutil attach -nobrowse -readonly -noautoopen -quiet -mountpoint "$work/image" "$dmg" || fail "the disk image cannot be opened"
fresh="$work/image/sccode.app"
[ "$(defaults read "$fresh/Contents/Info" CFBundleIdentifier 2>/dev/null)" = "$ID" ] || fail "the disk image does not hold sccode"
codesign --verify --deep --strict "$fresh" 2>/dev/null || fail "the app in the disk image is damaged"

to=${SCCODE_INSTALL_DIR:-}
if [ -z "$to" ]; then
  if [ -w /Applications ]; then to=/Applications; else to="$HOME/Applications"; fi
  # Asked to quit; it hands what runs to its service.
  if [ -n "$(lsappinfo find "bundleid=$ID" 2>/dev/null)" ]; then
    echo "Quitting the version that runs..."
    osascript -e "tell application id \"$ID\" to quit" >/dev/null 2>&1 || true
    for _ in $(seq 1 60); do [ -z "$(lsappinfo find "bundleid=$ID" 2>/dev/null)" ] && break; sleep 0.5; done
    [ -z "$(lsappinfo find "bundleid=$ID" 2>/dev/null)" ] || fail "it still runs: quit it, then run this again"
  fi
fi
mkdir -p "$to"

# Whole beside its place first, so the one there is only taken away when the new one is ready.
aside="$to/.sccode.app.new"
rm -rf "$aside"
ditto "$fresh" "$aside" || { rm -rf "$aside"; fail "it cannot be copied into $to"; }
xattr -dr com.apple.quarantine "$aside" 2>/dev/null || true
for name in sccode.app "SC Code.app"; do
  old="$to/$name"
  if [ -d "$old" ] && [ "$(defaults read "$old/Contents/Info" CFBundleIdentifier 2>/dev/null)" = "$ID" ]; then rm -rf "$old"; fi
done
[ ! -e "$to/sccode.app" ] || { rm -rf "$aside"; fail "$to/sccode.app is another app"; }
mv "$aside" "$to/sccode.app"

echo "Installed: $to/sccode.app"
[ "${SCCODE_NO_OPEN:-}" = 1 ] || open "$to/sccode.app"
