#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
dir=build/KitStudio.app/Contents/Resources
mkdir -p "$dir" build/KitStudio.iconset build/ModuleCache
swift -module-cache-path "$PWD/build/ModuleCache" mac/icon.swift
iconutil --convert icns build/KitStudio.iconset --output build/KitStudio.icns
cp build/KitStudio.html build/Notices.txt "$dir/"
sh vmkit/native/package.sh KitStudio 13.0 build/KitStudio.icns mac/main.swift
