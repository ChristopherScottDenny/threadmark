#!/usr/bin/env bash
# Stage exactly two installer assets from a fresh target-specific Tauri build.
set -euo pipefail
target=$1
bundle="src-tauri/target/$target/release/bundle"
version=$(node scripts/release-version.mjs)
prefix="release/Threadmark-v$version-$target"
mkdir -p release

stage() {
    local output=$1
    shift
    if [[ $# != 1 || ! -s "$1" ]]; then
        printf 'Expected one nonempty bundle for %s, found: %s\n' "$output" "$*" >&2
        exit 1
    fi
    cp "$1" "$output"
}

case "$target" in
    *-apple-darwin)
        app="$bundle/macos/Threadmark.app"
        test -x "$app/Contents/MacOS/threadmark-desktop"
        test -s "$app/Contents/Frameworks/libonnxruntime.dylib"
        test -s "$app/Contents/Resources/runtime/LICENSE"
        test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = "$version"
        for file in Threadmark-LICENSE.txt RUST-NOTICES.txt frontend-licenses.txt; do
            test -s "$app/Contents/Resources/licenses/$file"
        done
        codesign --verify --deep --strict "$app"
        ditto -c -k --sequesterRsrc --keepParent "$app" "$prefix.app.zip"
        stage "$prefix.dmg" "$bundle"/dmg/*.dmg
        hdiutil verify "$prefix.dmg"
        ;;
    *-pc-windows-msvc)
        stage "$prefix.msi" "$bundle"/msi/*.msi
        stage "$prefix-setup.exe" "$bundle"/nsis/*.exe
        ;;
    *-unknown-linux-gnu)
        dpkg-deb --contents "$bundle"/deb/*.deb | grep '/runtime/libonnxruntime.so$'
        stage "$prefix.deb" "$bundle"/deb/*.deb
        for file in Threadmark-LICENSE.txt RUST-NOTICES.txt frontend-licenses.txt; do
            dpkg-deb --contents "$prefix.deb" | grep -F "/licenses/$file"
        done
        stage "$prefix.AppImage" "$bundle"/appimage/*.AppImage
        ;;
    *) echo "Unsupported desktop target: $target" >&2; exit 1 ;;
esac
