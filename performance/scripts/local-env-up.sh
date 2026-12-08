#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
PID_DIR="/tmp/perf-local-pids"
LOG_DIR="/tmp/perf-local-logs"
mkdir -p "${PID_DIR}" "${LOG_DIR}"

BACKEND_PORT="${PERF_BACKEND_PORT:-38080}"
FRONTEND_PORT="${PERF_FRONTEND_PORT:-4173}"
DB_HOST_VAL="${DB_HOST:-127.0.0.1}"
DB_PORT_VAL="${DB_PORT:-33330}"
DB_USER_VAL="${DB_USER:-perf_user}"
DB_PASS_VAL="${DB_PASSWORD:-perf_pass}"
DB_NAME_VAL="${DB_NAME:-perf_onboarding_main}"
CLIN_DB_NAME_VAL="${CLINICAL_DB_NAME:-perf_onboarding_clinical}"

if [[ "${DB_NAME_VAL}" != *perf* ]] || [[ "${CLIN_DB_NAME_VAL}" != *perf* ]]; then
  echo "SAFETY STOP: DB_NAME and CLINICAL_DB_NAME must contain 'perf'" >&2
  exit 1
fi

# Stop any prior local perf processes cleanly
bash "${SCRIPT_DIR}/local-env-down.sh" >/dev/null 2>&1 || true

# Verify perf-eval-mysql TCP is reachable
node --input-type=module -e "
import net from 'node:net';
const s = net.connect(${DB_PORT_VAL}, '${DB_HOST_VAL}');
s.on('connect', () => { s.end(); process.exit(0); });
s.on('error', (e) => { console.error('MySQL not reachable:', e.message); process.exit(1); });
"

SECRETS_FILE="/tmp/perf-local-secrets.env"
if [[ -f "${SECRETS_FILE}" ]]; then
  # shellcheck disable=SC1090
  source "${SECRETS_FILE}"
else
  EPHEMERAL_MFA_KEY="${MFA_ENCRYPTION_KEY_BASE64:-$(openssl rand -base64 32)}"
  EPHEMERAL_CHAT_KEY="${CLIENT_CHAT_ENCRYPTION_KEY_BASE64:-$(openssl rand -base64 32)}"
  EPHEMERAL_JWT_SECRET="${JWT_SECRET:-$(openssl rand -hex 32)}"
  umask 077
  cat > "${SECRETS_FILE}" <<EOF
EPHEMERAL_MFA_KEY='${EPHEMERAL_MFA_KEY}'
EPHEMERAL_CHAT_KEY='${EPHEMERAL_CHAT_KEY}'
EPHEMERAL_JWT_SECRET='${EPHEMERAL_JWT_SECRET}'
EOF
fi

echo "[local-env-up] Starting isolated backend on http://127.0.0.1:${BACKEND_PORT} ..."
(
  cd "${REPO_ROOT}/backend"
  exec env -u GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON \
    -u GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64 \
    -u WORKSPACE_EMAIL_RELAY_URL \
    -u NOTIFYRE_API_TOKEN \
    -u VONAGE_API_KEY \
    -u VONAGE_API_SECRET \
    -u TWILIO_ACCOUNT_SID \
    -u CLAIM_MD_ACCOUNT_KEY \
    -u STRIPE_SECRET_KEY \
    -u GEMINI_API_KEY \
    -u PTONBOARDFILES \
    -u GCS_BUCKET_NAME \
    -u GCS_PROJECT_ID \
    -u GCP_PROJECT_ID \
    -u PROJECT_ID \
    PORT="${BACKEND_PORT}" \
    NODE_ENV="${PERF_NODE_ENV:-development}" \
    PERF_ISOLATION_MODE="1" \
    PERF_INSTRUMENTATION="1" \
    PERF_DISABLE_BG_WORKERS="${PERF_DISABLE_BG_WORKERS:-1}" \
    SKIP_DB_CONNECT="0" \
    DB_HOST="${DB_HOST_VAL}" \
    DB_PORT="${DB_PORT_VAL}" \
    DB_USER="${DB_USER_VAL}" \
    DB_PASSWORD="${DB_PASS_VAL}" \
    DB_NAME="${DB_NAME_VAL}" \
    CLINICAL_DB_HOST="${DB_HOST_VAL}" \
    CLINICAL_DB_PORT="${DB_PORT_VAL}" \
    CLINICAL_DB_USER="${DB_USER_VAL}" \
    CLINICAL_DB_PASSWORD="${DB_PASS_VAL}" \
    CLINICAL_DB_NAME="${CLIN_DB_NAME_VAL}" \
    STORAGE_TYPE="local" \
    JWT_SECRET="${EPHEMERAL_JWT_SECRET}" \
    MFA_ENCRYPTION_KEY_BASE64="${EPHEMERAL_MFA_KEY}" \
    CLIENT_CHAT_ENCRYPTION_KEY_BASE64="${EPHEMERAL_CHAT_KEY}" \
    CORS_ORIGIN="http://127.0.0.1:${FRONTEND_PORT},http://localhost:${FRONTEND_PORT}" \
    FRONTEND_URL="http://127.0.0.1:${FRONTEND_PORT}" \
    APP_BUILD_ID="perf-local-eval" \
    node src/bootstrap.js > "${LOG_DIR}/backend.log" 2>&1
) &
echo $! > "${PID_DIR}/backend.pid"

for i in $(seq 1 90); do
  if curl -fsS "http://127.0.0.1:${BACKEND_PORT}/readyz" >/dev/null 2>&1; then
    echo "[local-env-up] Backend ready on :${BACKEND_PORT}"
    break
  fi
  if ! kill -0 "$(cat "${PID_DIR}/backend.pid")" 2>/dev/null; then
    echo "[local-env-up] Backend crashed on startup. Tail log:" >&2
    tail -n 50 "${LOG_DIR}/backend.log" >&2
    exit 1
  fi
  sleep 1
done

if ! curl -fsS "http://127.0.0.1:${BACKEND_PORT}/readyz" >/dev/null 2>&1; then
  echo "[local-env-up] Backend readiness timed out. Tail log:" >&2
  tail -n 50 "${LOG_DIR}/backend.log" >&2
  exit 1
fi

if [[ -f "${REPO_ROOT}/frontend/dist/index.html" ]]; then
  echo "[local-env-up] Starting local frontend static+proxy server on http://127.0.0.1:${FRONTEND_PORT} ..."
  PERF_FRONTEND_PORT="${FRONTEND_PORT}" \
  PERF_BACKEND_URL="http://127.0.0.1:${BACKEND_PORT}" \
    node "${SCRIPT_DIR}/local-frontend-proxy.mjs" > "${LOG_DIR}/frontend.log" 2>&1 &
  echo $! > "${PID_DIR}/frontend.pid"
  sleep 1
  curl -fsS "http://127.0.0.1:${FRONTEND_PORT}/" >/dev/null
  echo "[local-env-up] Frontend proxy ready on :${FRONTEND_PORT}"
else
  echo "[local-env-up] frontend/dist/index.html not present; skipping frontend proxy (k6 API tests ready)"
fi

echo "[local-env-up] Perf metrics endpoint check:"
curl -fsS "http://127.0.0.1:${BACKEND_PORT}/api/perf/metrics" | head -c 300
echo ""
