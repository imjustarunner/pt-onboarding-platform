#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT="${GCP_PROJECT:-ptonboard-dev}"
REGION="${GCP_REGION:-us-west3}"
SQL_INSTANCE="${PERF_SQL_INSTANCE:-perf-ptonboard-mysql}"
PROXY_PORT="${PERF_GCP_PROXY_PORT:-33331}"

SECRETS_FILE="/tmp/perf-gcp-secrets.env"
# shellcheck disable=SC1090
source "${SECRETS_FILE}"

PROXY_BIN=""
for cand in /opt/homebrew/bin/cloud-sql-proxy "$(command -v cloud-sql-proxy || true)" "$(command -v cloud_sql_proxy || true)"; do
  if [[ -x "${cand}" ]] && "${cand}" --version >/dev/null 2>&1; then
    PROXY_BIN="${cand}"
    break
  fi
done
PROXY_PID=""
stop_proxy() {
  if [[ -n "${PROXY_PID}" ]] && kill -0 "${PROXY_PID}" 2>/dev/null; then
    kill "${PROXY_PID}" 2>/dev/null || true
    wait "${PROXY_PID}" 2>/dev/null || true
  fi
}
trap stop_proxy EXIT

"${PROXY_BIN}" "${PROJECT}:${REGION}:${SQL_INSTANCE}" --gcloud-auth --address=127.0.0.1 --port="${PROXY_PORT}" > /tmp/perf-gcp-proxy.log 2>&1 &
PROXY_PID=$!

node --input-type=module -e "
import net from 'node:net';
const deadline = Date.now() + 20000;
while (Date.now() < deadline) {
  try {
    await new Promise((res, rej) => {
      const s = net.connect(${PROXY_PORT}, '127.0.0.1');
      s.on('connect', () => { s.end(); res(); });
      s.on('error', rej);
    });
    process.exit(0);
  } catch { await new Promise(r => setTimeout(r, 300)); }
}
process.exit(1);
"

DB_HOST="127.0.0.1" DB_PORT="${PROXY_PORT}" DB_USER="perf_user" DB_PASSWORD="${PERF_DB_PASSWORD}" DB_NAME="perf_onboarding_main" \
  node "${SCRIPT_DIR}/reset-perf-login-windows.mjs"
