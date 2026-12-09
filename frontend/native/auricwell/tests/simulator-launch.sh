#!/bin/sh
# Run against a dedicated booted simulator with the candidate already installed.
set -eu
simulator="${1:?Supply the dedicated simulator UDID}"
bundle=com.auricwell.mobile
receipt=$(xcrun simctl launch --terminate-running-process "$simulator" "$bundle")
pid=${receipt##*: }
# UIKit's missing-scene failure occurs after launch returns a valid PID.
sleep 5
if ! xcrun simctl spawn "$simulator" launchctl list | awk -v pid="$pid" -v app="$bundle" '$1 == pid && index($3, app) { alive=1 } END { exit !alive }'; then
  echo "AuricWell exited during first-scene startup" >&2
  exit 1
fi
echo "AuricWell reached a running foreground process after cold launch (PID $pid)"
