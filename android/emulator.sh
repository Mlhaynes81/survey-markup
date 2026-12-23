#!/usr/bin/env bash
# Starts a simulated phone on GitHub's build machine. With an app named as $1: installs it and turns on airplane mode.
set -euo pipefail
trap 'code=$?; if [ $code != 0 ]; then echo "--- simulator log"; tail -60 emulator.log; adb devices; df -h . | tail -1; fi' EXIT
SDK=$ANDROID_HOME; export ANDROID_AVD_HOME="$HOME/.android/avd"; mkdir -p "$ANDROID_AVD_HOME"; IMG="system-images;android-36;google_apis;x86_64"; export PATH="$SDK/platform-tools:$SDK/emulator:$SDK/cmdline-tools/latest/bin:$PATH"
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null; sudo udevadm control --reload-rules; sudo udevadm trigger --name-match=kvm
for try in 1 2 3; do sdkmanager emulator "$IMG" >/dev/null && break; sleep 5; done; echo no | avdmanager create avd -n phone -k "$IMG" -d pixel_7 --force >/dev/null; emulator -list-avds; emulator -accel-check || true
nohup emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -camera-back emulated -memory 4096 >emulator.log 2>&1 &
timeout 150 adb wait-for-device; timeout 420 bash -c 'until [ "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 3; done'; adb shell settings put global window_animation_scale 0
[ -n "${1:-}" ] || { echo "Ready, with a signal"; exit 0; }
adb install "$1"; adb shell cmd connectivity airplane-mode enable; sleep 3; echo "Airplane mode: $(adb shell settings get global airplane_mode_on)"; adb shell ping -c1 -W2 1.1.1.1 >/dev/null 2>&1 && { echo "Still online"; exit 1; } || echo "No signal, as wanted"
