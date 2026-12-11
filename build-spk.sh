#!/bin/sh
# Ehitab Synology paketi: dist/RPEHaldus-<versioon>.spk
set -eu
MODE="${1:-native}"
case "$MODE" in native|--container) ;; *) echo "Kasutus: $0 [--container amd64|arm64 PILDIFAIL]" >&2; exit 2 ;; esac
if [ "$MODE" = "--container" ]; then
  PLATFORM="${2:-}"
  IMAGE_ARCHIVE="${3:-}"
  case "$PLATFORM" in amd64) SYN_ARCH=x86_64 ;; arm64) SYN_ARCH=armv8 ;; *) echo "Vali amd64 või arm64" >&2; exit 2 ;; esac
  case "$IMAGE_ARCHIVE" in /*) ;; *) IMAGE_ARCHIVE="$(pwd)/$IMAGE_ARCHIVE" ;; esac
  [ -f "$IMAGE_ARCHIVE" ] || { echo "Konteineripildi fail puudub" >&2; exit 2; }
fi
cd "$(dirname "$0")"
APP_VER="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' package.json | head -1)"
VER="$APP_VER-$(date +%Y%m%d)"
B=build/spk; rm -rf build; mkdir -p "$B/pkg" dist
cp -r server.js seed.js package.json lib public ui templates "$B/pkg/"
sed "s/__VERSION__/$VER/" spk/INFO.tpl > "$B/INFO"
cp -r spk/scripts spk/conf spk/WIZARD_UIFILES spk/PACKAGE_ICON.PNG spk/PACKAGE_ICON_256.PNG "$B/"
SUFFIX=""
if [ "$MODE" = "--container" ]; then
  SUFFIX="-Container-$PLATFORM"
  # docker save stores the image tag in manifest.json. Verify it before embedding it.
  tar -xOzf "$IMAGE_ARCHIVE" manifest.json | node -e '
    const tag = process.argv[1];
    const entries = JSON.parse(require("fs").readFileSync(0, "utf8"));
    if (!entries.some(entry => entry.RepoTags?.includes(tag))) process.exit(1);
  ' "rpe-haldus:$APP_VER-$PLATFORM" || { echo "Arhiivis puudub õige RPE konteineripilt" >&2; exit 1; }
  cp "$IMAGE_ARCHIVE" "$B/pkg/rpe-image.tar.gz"
  mkdir -p "$B/pkg/container"
  cp spk/container/setup "$B/pkg/container/"
  chmod 755 "$B/pkg/container/setup"
  printf '%s\n' "rpe-haldus:$APP_VER-$PLATFORM" > "$B/pkg/container/image-name"
  cp spk/container/resource "$B/conf/resource"
  cp spk/container/start-stop-status "$B/scripts/start-stop-status"
  for hook in postinst postupgrade; do
    cat > "$B/scripts/$hook" <<'HOOK'
#!/bin/sh
exec "${SYNOPKG_PKGDEST:-/var/packages/RPEPakkumised/target}/container/setup"
HOOK
  done
  sed -i -e 's/^os_min_ver=.*/os_min_ver="7.2.1-69057"/' \
    -e 's/^install_dep_packages=.*/install_dep_packages="ContainerManager>=20.10.23-1432"/' \
    -e "s/^arch=.*/arch=\"$SYN_ARCH\"/" -e '/^dsmuidir=/d' -e '/^dsmappname=/d' -e 's/^silent_upgrade=.*/silent_upgrade="no"/' "$B/INFO"
  # Both install and upgrade ask for storage and network. Fresh install also creates an admin.
  {
    printf '[\n'
    cat spk/container/wizard-snippet
    printf ',\n{\n'
    sed -n '/"step_title": "RPE Haldus – administraator"/,/^JSON$/p' spk/WIZARD_UIFILES/install_uifile.sh | sed '$d'
  } > "$B/install.json"
  {
    printf '[\n'
    cat spk/container/wizard-snippet
    printf ',\n'
    # Existing static upgrade JSON uses doubled JSON backslashes. Preserve them in the shell here-doc.
    sed -e '1s/^\[//' -e 's/\\/\\\\/g' spk/WIZARD_UIFILES/upgrade_uifile
  } > "$B/upgrade.json"
  for step in install upgrade; do
    awk '/^__WIZARD_CONTENT__$/ { while ((getline line < content) > 0) print line; next } { print }' content="$B/$step.json" spk/container/install-wizard > "$B/WIZARD_UIFILES/${step}_uifile.sh"
  done
  rm -f "$B/WIZARD_UIFILES/upgrade_uifile"
fi
tar -czf "$B/package.tgz" -C "$B/pkg" .
echo "checksum=\"$(md5sum "$B/package.tgz" | cut -d' ' -f1)\"" >> "$B/INFO"
chmod 755 "$B"/scripts/* "$B"/WIZARD_UIFILES/*
OUT="dist/RPEHaldus$SUFFIX-$VER.spk"
tar -cf "$OUT" -C "$B" INFO package.tgz scripts conf WIZARD_UIFILES PACKAGE_ICON.PNG PACKAGE_ICON_256.PNG
rm -rf build
echo "Valmis: $OUT"
