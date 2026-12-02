#!/usr/bin/env bash
set -euo pipefail

install_log=$(mktemp)
trap 'rm -f "$install_log"' EXIT

install_ghostscript() {
  sudo apt-get -o APT::Update::Error-Mode=any -o Acquire::Retries=2 update -qq &&
    sudo apt-get -o Acquire::Retries=2 install -y --no-install-recommends ghostscript
}

if ! install_ghostscript >"$install_log" 2>&1; then
  cat "$install_log"
  if ! grep -Eq "Package 'ghostscript' has no installation candidate|Temporary failure resolving|Connection timed out|Failed to fetch|Hash Sum mismatch" "$install_log"; then
    exit 1
  fi
  echo "::warning::Ghostscript provisioning failed. Refreshing package metadata and retrying once."
  sleep 5
  install_ghostscript
else
  cat "$install_log"
fi

gs --version
