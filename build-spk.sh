#!/bin/sh
# Ehitab Synology paketi: dist/RPEPakkumised-<versioon>.spk
set -e
cd "$(dirname "$0")"
VER="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' package.json | head -1)-$(date +%Y%m%d)"
B=build/spk; rm -rf build; mkdir -p "$B/pkg" dist
cp -r server.js seed.js package.json lib public ui templates "$B/pkg/"
tar -czf "$B/package.tgz" -C "$B/pkg" .
sed "s/__VERSION__/$VER/" spk/INFO.tpl > "$B/INFO"
echo "checksum=\"$(md5sum "$B/package.tgz" | cut -d' ' -f1)\"" >> "$B/INFO"
cp -r spk/scripts spk/conf spk/WIZARD_UIFILES spk/PACKAGE_ICON.PNG spk/PACKAGE_ICON_256.PNG "$B/"
chmod 755 "$B"/scripts/* "$B"/WIZARD_UIFILES/*
OUT="dist/RPEPakkumised-$VER.spk"
tar -cf "$OUT" -C "$B" INFO package.tgz scripts conf WIZARD_UIFILES PACKAGE_ICON.PNG PACKAGE_ICON_256.PNG
rm -rf build
echo "Valmis: $OUT"
