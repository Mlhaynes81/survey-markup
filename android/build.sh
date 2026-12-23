#!/usr/bin/env bash
# Packs the web app and its PDF tools into an Android app. Runs on GitHub's build machine (see .github/workflows/android.yml).
# Makes: out/unsigned.apk (to be signed with the private key, which is never on GitHub) and out/test.apk (for the emulator test only).
set -euo pipefail
cd "$(dirname "$0")"; rm -rf out; mkdir -p out/web out/classes out/res/drawable-nodpi
SDK=$ANDROID_HOME; JAR=$SDK/platforms/android-36/android.jar; export PATH="$SDK/build-tools/36.0.0:$PATH"

# the web app, without the parts only a website needs
cp ../index.html ../*.js ../*.css ../*.webmanifest ../icon-*.png out/web/; rm out/web/sw.js
name=$(grep -o '[0-9]\{4\}-[0-9][0-9]-[0-9][0-9]\.[0-9]*' ../sw.js); n=${name#*.}; day=${name%.*}; code=$(printf '%s%02d' "${day//-/}" "$n")

# the PDF tools, checked against the fingerprints already in the code
get() { mkdir -p "out/web/lib/$(dirname "$1")"; curl -sSfL "https://cdnjs.cloudflare.com/ajax/libs/$1" -o "out/web/lib/$1"; sum=$(openssl dgst -sha512 -binary "out/web/lib/$1" | base64 -w0); grep -qF "sha512-$sum" "../$2" || { echo "Wrong fingerprint: $1"; exit 1; }; }
get pdf.js/3.11.174/pdf.min.js plan.js; get pdf.js/3.11.174/pdf.worker.min.js plan.js; get pdf-lib/1.17.1/pdf-lib.min.js export.js

cp -r res out/; cp ../icon-512.png out/res/drawable-nodpi/logo.png; aapt2 compile --dir out/res -o out/res.zip
javac --release 11 -Xlint:-options -cp "$JAR" -d out/classes Main.java; d8 --release --min-api 29 --lib "$JAR" --output out $(find out/classes -name '*.class')
pack() { mkdir -p out/tmp/assets; rm -rf out/tmp/assets/web; cp -r out/web out/tmp/assets/web; aapt2 link -o out/raw.apk -I "$JAR" --manifest AndroidManifest.xml -A out/tmp/assets --version-code "$code" --version-name "$name" $2 out/res.zip; (cd out && zip -q raw.apk classes.dex); zipalign -f 4 out/raw.apk "out/$1"; }
pack unsigned.apk ''; pack test.apk --debug-mode
keytool -genkeypair -keystore out/test.jks -storepass android -alias t -keyalg RSA -dname CN=test -validity 30 2>/dev/null; apksigner sign --ks out/test.jks --ks-pass pass:android out/test.apk; rm out/test.jks
aapt2 dump badging out/unsigned.apk | grep -E "^package|sdkVersion|targetSdk|uses-permission|launchable"; ls -l out/*.apk
