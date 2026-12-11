#!/bin/sh
set -eu

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
sdk_dir=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
tools_dir="$sdk_dir/build-tools/${RPE_ANDROID_BUILD_TOOLS:-35.0.0}"
android_jar="$sdk_dir/platforms/android-35/android.jar"
lambda_jar="$tools_dir/core-lambda-stubs.jar"
output_dir=${1:-"$project_dir/.build/output"}
work_dir=${RPE_ANDROID_WORK_DIR:-"$project_dir/.build"}

if [ ! -f "$android_jar" ] || [ ! -x "$tools_dir/aapt2" ]; then
    echo "Vaja on Android SDK Platform 35 ja Build Tools 35.0.0. Määra ANDROID_HOME." >&2
    exit 1
fi

mkdir -p "$output_dir" "$work_dir"
output_dir=$(CDPATH= cd -- "$output_dir" && pwd)
work_dir=$(CDPATH= cd -- "$work_dir" && pwd)
temp_dir=$(mktemp -d "$work_dir/apk.XXXXXX")
trap 'rm -rf "$temp_dir"' EXIT

keystore=${RPE_ANDROID_KEYSTORE:-}
if [ -z "$keystore" ]; then
    apk="$output_dir/RPE-Tookaart-0.1.0-test.apk"
    keystore="$work_dir/test-signing.p12"
    key_alias=rpe-android-test
    export RPE_ANDROID_KEYSTORE_PASSWORD=android RPE_ANDROID_KEY_PASSWORD=android
    if [ ! -f "$keystore" ]; then
        keytool -genkeypair -storetype PKCS12 -keyalg RSA -keysize 2048 -validity 3650 \
            -keystore "$keystore" -storepass:env RPE_ANDROID_KEYSTORE_PASSWORD \
            -alias "$key_alias" -dname 'CN=RPE Töökaart test'
    fi
    set -- --rename-manifest-package ee.rpe.haldus.tookaart.test
else
    apk="$output_dir/RPE-Tookaart-0.1.0.apk"
    key_alias=${RPE_ANDROID_KEY_ALIAS:?Määra RPE_ANDROID_KEY_ALIAS}
    : "${RPE_ANDROID_KEYSTORE_PASSWORD:?Määra RPE_ANDROID_KEYSTORE_PASSWORD}"
    : "${RPE_ANDROID_KEY_PASSWORD:?Määra RPE_ANDROID_KEY_PASSWORD}"
    set --
fi

mkdir -p "$temp_dir/classes" "$temp_dir/dex"

"$tools_dir/aapt2" compile --dir "$project_dir/res" -o "$temp_dir/resources.zip"
"$tools_dir/aapt2" link -I "$android_jar" --manifest "$project_dir/AndroidManifest.xml" \
    -o "$temp_dir/unsigned.apk" "$temp_dir/resources.zip" "$@"

set -- "$project_dir/src/ee/rpe/haldus/tookaart/"*.java
if [ -n "${RPE_ANDROID_ECJ_JAR:-}" ]; then
    java -jar "$RPE_ANDROID_ECJ_JAR" -nowarn -encoding UTF-8 -source 8 -target 8 \
        -bootclasspath "$android_jar" -classpath "$lambda_jar" -d "$temp_dir/classes" "$@"
else
    javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$android_jar" \
        -classpath "$lambda_jar" -d "$temp_dir/classes" "$@"
fi
( cd "$temp_dir/classes" && zip -qr "$temp_dir/classes.jar" . )
"$tools_dir/d8" --min-api 26 --lib "$android_jar" --output "$temp_dir/dex" "$temp_dir/classes.jar"
( cd "$temp_dir/dex" && zip -q "$temp_dir/unsigned.apk" classes.dex )
"$tools_dir/zipalign" -f -p 4 "$temp_dir/unsigned.apk" "$temp_dir/aligned.apk"
"$tools_dir/apksigner" sign --ks "$keystore" --ks-key-alias "$key_alias" \
    --ks-pass env:RPE_ANDROID_KEYSTORE_PASSWORD --key-pass env:RPE_ANDROID_KEY_PASSWORD \
    --v4-signing-enabled false --out "$temp_dir/signed.apk" "$temp_dir/aligned.apk"
"$tools_dir/apksigner" verify --verbose "$temp_dir/signed.apk"

cp "$temp_dir/signed.apk" "$apk"
printf 'Android APK: %s\n' "$apk"
