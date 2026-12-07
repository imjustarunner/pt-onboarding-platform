#!/usr/bin/env bash
set -euo pipefail
PID_DIR="/tmp/perf-local-pids"

for name in frontend backend; do
  if [[ -f "${PID_DIR}/${name}.pid" ]]; then
    pid="$(cat "${PID_DIR}/${name}.pid" || true)"
    if [[ -n "${pid}" ]] && kill -0 "${pid}" 2>/dev/null; then
      kill "${pid}" 2>/dev/null || true
      sleep 0.5
      kill -9 "${pid}" 2>/dev/null || true
    fi
    rm -f "${PID_DIR}/${name}.pid"
  fi
done
if [[ "${1:-}" == "--purge" ]]; then
  rm -f /tmp/perf-local-secrets.env /tmp/perf-bench-sessions.json
fi
echo "[local-env-down] Local perf processes stopped."
