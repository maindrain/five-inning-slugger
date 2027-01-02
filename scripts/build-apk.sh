#!/usr/bin/env bash
# build-apk.sh — Builds a self-contained, signed Android debug APK for Slug City
# using the Android SDK (aapt2, d8, zipalign, apksigner) and JDK (javac, keytool).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-/opt/android-sdk}}"
BUILD_TOOLS="${ANDROID_SDK}/build-tools/35.0.0"
ANDROID_JAR="${ANDROID_SDK}/platforms/android-35/android.jar"

AAPT2="${BUILD_TOOLS}/aapt2"
D8="${BUILD_TOOLS}/d8"
ZIPALIGN="${BUILD_TOOLS}/zipalign"
APKSIGNER="${BUILD_TOOLS}/apksigner"

for bin in "${AAPT2}" "${D8}" "${ZIPALIGN}" "${APKSIGNER}" "${ANDROID_JAR}"; do
  if [[ ! -e "${bin}" ]]; then
    echo "ERROR: Required Android SDK component not found: ${bin}" >&2
    exit 1
  fi
done

BUILD_DIR="${ROOT_DIR}/android/build"
ASSETS_WWW="${BUILD_DIR}/assets/www"
RES_COMPILED="${BUILD_DIR}/res_compiled"
OBJ_DIR="${BUILD_DIR}/obj"
DEX_DIR="${BUILD_DIR}/dex"
GEN_DIR="${BUILD_DIR}/gen"
OUT_DIR="${ROOT_DIR}/dist"
OUT_APK="${OUT_DIR}/slug-city.apk"

rm -rf "${BUILD_DIR}"
mkdir -p "${ASSETS_WWW}" "${RES_COMPILED}" "${OBJ_DIR}" "${DEX_DIR}" "${GEN_DIR}" "${OUT_DIR}"

echo "[1/6] Staging game web assets -> ${ASSETS_WWW}"
cp "${ROOT_DIR}/game/index.html" "${ASSETS_WWW}/index.html"
cp -R "${ROOT_DIR}/game/css" "${ASSETS_WWW}/css"
cp -R "${ROOT_DIR}/game/js" "${ASSETS_WWW}/js"
if [[ -d "${ROOT_DIR}/game/assets" ]]; then
  cp -R "${ROOT_DIR}/game/assets" "${ASSETS_WWW}/assets"
fi
# Hide external GitHub source link inside the native Android APK shell.
sed -i 's|<a id="source-link"[^>]*>Source on GitHub</a>||' "${ASSETS_WWW}/index.html"

echo "[2/6] Compiling Android resources with aapt2"
"${AAPT2}" compile --dir "${ROOT_DIR}/android/res" -o "${RES_COMPILED}/res.zip"
"${AAPT2}" link \
  -I "${ANDROID_JAR}" \
  --manifest "${ROOT_DIR}/android/AndroidManifest.xml" \
  -A "${BUILD_DIR}/assets" \
  --java "${GEN_DIR}" \
  -o "${BUILD_DIR}/unsigned-unaligned.apk" \
  "${RES_COMPILED}/res.zip"

echo "[3/6] Compiling MainActivity.java"
javac --release 11 \
  -classpath "${ANDROID_JAR}" \
  -d "${OBJ_DIR}" \
  "${GEN_DIR}/com/maindrain/slugcity/R.java" \
  "${ROOT_DIR}/android/src/com/maindrain/slugcity/MainActivity.java"

echo "[4/6] Converting bytecode to classes.dex with d8"
"${D8}" \
  --min-api 24 \
  --lib "${ANDROID_JAR}" \
  --output "${DEX_DIR}" \
  $(find "${OBJ_DIR}" -name '*.class')

echo "[5/6] Packaging & zipaligning APK"
cp "${BUILD_DIR}/unsigned-unaligned.apk" "${BUILD_DIR}/with-dex.apk"
(cd "${DEX_DIR}" && zip -q -u "${BUILD_DIR}/with-dex.apk" classes.dex)
"${ZIPALIGN}" -p -f 4 "${BUILD_DIR}/with-dex.apk" "${BUILD_DIR}/aligned.apk"

echo "[6/6] Signing APK with debug keystore"
KEYSTORE="${HOME}/.android/slug-city-debug.keystore"
mkdir -p "${HOME}/.android"
if [[ ! -f "${KEYSTORE}" ]]; then
  keytool -genkeypair -v \
    -keystore "${KEYSTORE}" \
    -storepass android \
    -alias slugcitydebug \
    -keypass android \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=Slug City, OU=Arcade, O=Maindrain, L=City, S=CA, C=US" >/dev/null 2>&1
fi

"${APKSIGNER}" sign \
  --ks "${KEYSTORE}" \
  --ks-pass pass:android \
  --ks-key-alias slugcitydebug \
  --key-pass pass:android \
  --out "${OUT_APK}" \
  "${BUILD_DIR}/aligned.apk"

"${APKSIGNER}" verify --print-certs "${OUT_APK}"
ls -lh "${OUT_APK}"
echo "SUCCESS: Built signed Android APK at ${OUT_APK}"
