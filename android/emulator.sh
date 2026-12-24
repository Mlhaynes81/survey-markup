#!/usr/bin/env bash
# Starts a simulated phone on GitHub's build machine. Installs the app named as $1 and turns on airplane mode.
set -euo pipefail
trap 'code=$?; if [ $code != 0 ]; then echo "--- simulator log"; tail -60 emulator.log; adb devices; df -h . | tail -1; fi' EXIT
SDK=$ANDROID_HOME; export ANDROID_AVD_HOME="$HOME/.android/avd"; mkdir -p "$ANDROID_AVD_HOME"; IMG="system-images;android-36;google_apis;x86_64"; export PATH="$SDK/platform-tools:$SDK/emulator:$SDK/cmdline-tools/latest/bin:$PATH"
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null; sudo udevadm control --reload-rules; sudo udevadm trigger --name-match=kvm
for try in 1 2 3; do sdkmanager emulator "$IMG" >/dev/null && break; sleep 5; done; echo no | avdmanager create avd -n phone -k "$IMG" -d pixel_7 --force >/dev/null; emulator -list-avds; emulator -accel-check || true
nohup emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -camera-back emulated -memory 4096 >emulator.log 2>&1 &
timeout 150 adb wait-for-device; timeout 420 bash -c 'until [ "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 3; done'; timeout 120 bash -c 'until adb shell pm path android >/dev/null 2>&1 && adb shell ls /sdcard/Download >/dev/null 2>&1; do sleep 2; done'; adb shell settings put global window_animation_scale 0
for try in 1 2 3 4 5; do adb install -r "$1" && break; [ $try = 5 ] && exit 1; sleep 5; done; adb shell cmd connectivity airplane-mode enable; for i in $(seq 1 15); do sleep 2; adb shell ping -c1 -W1 1.1.1.1 >/dev/null 2>&1 || break; done; echo "Airplane mode: $(adb shell settings get global airplane_mode_on)"; adb shell ping -c1 -W2 1.1.1.1 >/dev/null 2>&1 && { echo "Still online"; exit 1; } || echo "No signal, as wanted"
