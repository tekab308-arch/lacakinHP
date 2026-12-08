#!/usr/bin/env zsh
set -euo pipefail

# ==============================================================================
# Skrip Rilis Otomatis LacakHP (Build APK -> Update SHA-256 & version.json -> Deploy Web)
# Cara pakai:
#   ./publish-update.sh
#   ./publish-update.sh 3 "2.1" "Catatan perubahan rilis baru"
# ==============================================================================

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export VERCEL_DISABLE_UPDATE_CHECK=1

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
ANDROID_DIR="$ROOT_DIR/tracker-android"
WEB_DIR="$ROOT_DIR/tracker-web"
GRADLE_FILE="$ANDROID_DIR/app/build.gradle.kts"
APK_SOURCE="$ANDROID_DIR/app/build/outputs/apk/full/release/app-full-release.apk"
APK_UPLOAD_PATH="$ANDROID_DIR/app/build/outputs/apk/full/release/lacakhp-resmi.apk"
APK_DEST="$WEB_DIR/public/lacakhp-resmi.apk"
VERSION_JSON="$WEB_DIR/public/version.json"
EXPECTED_CERT_SHA256="50:AE:5A:89:C8:1B:5F:A0:C9:E1:C7:F2:77:94:30:E5:78:87:E2:EB:B3:92:EB:75:31:77:08:BA:B5:BF:2F:93"

if [[ $# -ge 2 ]]; then
  NEW_CODE="$1"
  NEW_NAME="$2"
  sed -i '' -E "s/versionCode = [0-9]+/versionCode = $NEW_CODE/" "$GRADLE_FILE"
  sed -i '' -E "s/versionName = \"[^\"]+\"/versionName = \"$NEW_NAME\"/" "$GRADLE_FILE"
fi

NOTES="${3:-Pembaruan LacakHP v2.8: kunci rilis permanen resmi LacakHP, penghapusan Mode Penyamaran (Stealth), & hosting biner APK via GitHub Releases.}"
HOST_APK_ON_GITHUB="${HOST_APK_ON_GITHUB:-1}"

VER_CODE=$(grep -E "versionCode = " "$GRADLE_FILE" | sed -E 's/.*versionCode = ([0-9]+).*/\1/')
VER_NAME=$(grep -E "versionName = " "$GRADLE_FILE" | sed -E 's/.*versionName = "([^"]+)".*/\1/')

echo "==> [1/4] Mem-build APK Release Non-Debuggable LacakHP v$VER_NAME (Build $VER_CODE)..."
cd "$ANDROID_DIR"
./gradlew --no-daemon assembleFullRelease assemblePlayRelease

APKSIGNER_BIN=""
if command -v apksigner >/dev/null 2>&1; then
  APKSIGNER_BIN="apksigner"
elif [[ -x "$HOME/Library/Android/sdk/build-tools/36.0.0/apksigner" ]]; then
  APKSIGNER_BIN="$HOME/Library/Android/sdk/build-tools/36.0.0/apksigner"
fi

if [[ -n "$APKSIGNER_BIN" ]]; then
  ACTUAL_CERT=$("$APKSIGNER_BIN" verify --print-certs "$APK_SOURCE" | grep "SHA-256 digest:" | head -n 1 | awk '{print $NF}' | tr '[:lower:]' '[:upper:]')
  EXPECTED_HEX=$(echo "$EXPECTED_CERT_SHA256" | tr -d ':')
  if [[ -n "$ACTUAL_CERT" && "$ACTUAL_CERT" != "$EXPECTED_HEX" ]]; then
    echo "❌ GAGAL: Sertifikat APK ($ACTUAL_CERT) tidak cocok dengan sertifikat resmi ($EXPECTED_HEX)!" >&2
    exit 1
  fi
fi

echo "==> [2/4] Menghitung checksum SHA-256 & menyiapkan distribusi APK..."
mkdir -p "$WEB_DIR/public"
cp "$APK_SOURCE" "$APK_UPLOAD_PATH"
APK_SHA256=$(shasum -a 256 "$APK_UPLOAD_PATH" | awk '{print $1}')

APK_PUBLIC_URL="https://lacakinhp110.my.id/lacakhp-resmi.apk"
if [[ "$HOST_APK_ON_GITHUB" == "1" ]]; then
  rm -f "$APK_DEST"
  RELEASE_TAG="v$VER_NAME"
  APK_PUBLIC_URL="https://github.com/tekab308-arch/lacakinHP/releases/download/${RELEASE_TAG}/lacakhp-resmi.apk"
  if command -v gh >/dev/null 2>&1; then
    echo "==> Mengunggah APK ke GitHub Releases ($RELEASE_TAG)..."
    if gh release view "$RELEASE_TAG" >/dev/null 2>&1; then
      gh release upload "$RELEASE_TAG" "$APK_UPLOAD_PATH" --clobber
    else
      gh release create "$RELEASE_TAG" "$APK_UPLOAD_PATH" \
        --title "LacakHP $RELEASE_TAG (Build $VER_CODE)" \
        --notes "$NOTES (APK SHA-256: $APK_SHA256)"
    fi
  else
    echo "⚠️  gh CLI belum terpasang. Unggah manual $APK_UPLOAD_PATH ke GitHub Release tag $RELEASE_TAG sebelum deploy!"
  fi
else
  cp "$APK_SOURCE" "$APK_DEST"
fi

cat > "$VERSION_JSON" <<EOF
{
  "versionCode": $VER_CODE,
  "versionName": "$VER_NAME",
  "apkUrl": "$APK_PUBLIC_URL",
  "certSha256": "$EXPECTED_CERT_SHA256",
  "apkSha256": "$APK_SHA256",
  "notes": "$NOTES"
}
EOF

echo "==> [3/4] Mem-build Portal Web LacakHP..."
cd "$WEB_DIR"
npm run build

echo "==> [4/4] Men-deploy ke https://lacakinhp110.my.id..."
npx vercel --prod --yes

echo "✅ Selesai! LacakHP v$VER_NAME (Build $VER_CODE) dengan SHA-256 $APK_SHA256 sudah live di https://lacakinhp110.my.id"
