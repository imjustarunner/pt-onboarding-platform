#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

PROJECT="${GCP_PROJECT:-ptonboard-dev}"
REGION="${GCP_REGION:-us-west3}"
ZONE="${GCP_ZONE:-us-west3-b}"
SQL_INSTANCE="${PERF_SQL_INSTANCE:-perf-ptonboard-mysql}"
BACKEND_SERVICE="${PERF_BACKEND_SERVICE:-perf-onboarding-backend}"
FRONTEND_SERVICE="${PERF_FRONTEND_SERVICE:-perf-onboarding-frontend}"
PROXY_PORT="${PERF_GCP_PROXY_PORT:-33331}"

if [[ "${SQL_INSTANCE}" != perf-* ]] || [[ "${BACKEND_SERVICE}" != perf-* ]] || [[ "${FRONTEND_SERVICE}" != perf-* ]]; then
  echo "SAFETY STOP: All Option A GCP resource names must start with perf-" >&2
  exit 1
fi

echo "[gcp-provision] Running preflight cost projection..."
node "${SCRIPT_DIR}/gcp-cost-guard.mjs" estimate --hours 6 --disk-gb 147 --backend-instances 1.5 --build-mins 30
node "${SCRIPT_DIR}/gcp-cost-guard.mjs" record-start

SECRETS_FILE="/tmp/perf-gcp-secrets.env"
if [[ ! -f "${SECRETS_FILE}" ]]; then
  umask 077
  cat > "${SECRETS_FILE}" <<EOF
PERF_DB_PASSWORD='$(openssl rand -hex 20)'
PERF_JWT_SECRET='$(openssl rand -hex 32)'
PERF_MFA_KEY='$(openssl rand -base64 32)'
PERF_CHAT_KEY='$(openssl rand -base64 32)'
EOF
fi
# shellcheck disable=SC1090
source "${SECRETS_FILE}"

# 1. Create isolated Cloud SQL MySQL 8.0 (production-equivalent db-custom-2-8192 + 147GB PD_SSD)
if gcloud sql instances describe "${SQL_INSTANCE}" --project="${PROJECT}" >/dev/null 2>&1; then
  echo "[gcp-provision] Reusing existing ${SQL_INSTANCE}"
else
  echo "[gcp-provision] Creating isolated Cloud SQL ${SQL_INSTANCE} (db-custom-2-8192, 147GB PD_SSD, ${ZONE}) ..."
  gcloud sql instances create "${SQL_INSTANCE}" \
    --project="${PROJECT}" \
    --database-version=MYSQL_8_0 \
    --tier=db-custom-2-8192 \
    --storage-type=SSD \
    --storage-size=147GB \
    --no-storage-auto-increase \
    --zone="${ZONE}" \
    --availability-type=zonal \
    --no-backup \
    --quiet
fi

# 2. Create perf_onboarding_main, perf_onboarding_clinical, and perf_user
for db in perf_onboarding_main perf_onboarding_clinical; do
  if ! gcloud sql databases describe "${db}" --instance="${SQL_INSTANCE}" --project="${PROJECT}" >/dev/null 2>&1; then
    gcloud sql databases create "${db}" --instance="${SQL_INSTANCE}" --project="${PROJECT}" \
      --charset=utf8mb4 --collation=utf8mb4_unicode_ci --quiet
  fi
done

if gcloud sql users list --instance="${SQL_INSTANCE}" --project="${PROJECT}" --format='value(name)' | grep -qx 'perf_user'; then
  gcloud sql users set-password perf_user --host='%' --instance="${SQL_INSTANCE}" --project="${PROJECT}" --password="${PERF_DB_PASSWORD}" --quiet
else
  gcloud sql users create perf_user --host='%' --instance="${SQL_INSTANCE}" --project="${PROJECT}" --password="${PERF_DB_PASSWORD}" --quiet
fi

# 3. Bootstrap schema & seed synthetic dataset via Cloud SQL Auth Proxy (never exposed directly over public SQL)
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

echo "[gcp-provision] Starting Cloud SQL Auth Proxy on 127.0.0.1:${PROXY_PORT} ..."
"${PROXY_BIN}" "${PROJECT}:${REGION}:${SQL_INSTANCE}" --address=127.0.0.1 --port="${PROXY_PORT}" > /tmp/perf-gcp-proxy.log 2>&1 &
PROXY_PID=$!

node --input-type=module -e "
import net from 'node:net';
const deadline = Date.now() + 30000;
while (Date.now() < deadline) {
  try {
    await new Promise((res, rej) => {
      const s = net.connect(${PROXY_PORT}, '127.0.0.1');
      s.on('connect', () => { s.end(); res(); });
      s.on('error', rej);
    });
    process.exit(0);
  } catch { await new Promise(r => setTimeout(r, 500)); }
}
process.exit(1);
"

echo "[gcp-provision] Bootstrapping isolated main + clinical schemas on ${SQL_INSTANCE} ..."
DB_HOST="127.0.0.1" DB_PORT="${PROXY_PORT}" DB_USER="perf_user" DB_PASSWORD="${PERF_DB_PASSWORD}" DB_NAME="perf_onboarding_main" \
CLINICAL_DB_HOST="127.0.0.1" CLINICAL_DB_PORT="${PROXY_PORT}" CLINICAL_DB_USER="perf_user" CLINICAL_DB_PASSWORD="${PERF_DB_PASSWORD}" CLINICAL_DB_NAME="perf_onboarding_clinical" \
  node "${SCRIPT_DIR}/bootstrap-schema.mjs"

echo "[gcp-provision] Seeding zero-PII synthetic dataset on ${SQL_INSTANCE} ..."
DB_HOST="127.0.0.1" DB_PORT="${PROXY_PORT}" DB_USER="perf_user" DB_PASSWORD="${PERF_DB_PASSWORD}" DB_NAME="perf_onboarding_main" \
CLINICAL_DB_HOST="127.0.0.1" CLINICAL_DB_PORT="${PROXY_PORT}" CLINICAL_DB_USER="perf_user" CLINICAL_DB_PASSWORD="${PERF_DB_PASSWORD}" CLINICAL_DB_NAME="perf_onboarding_clinical" \
  node "${SCRIPT_DIR}/seed-synthetic.mjs"

stop_proxy
PROXY_PID=""

# 4. Deploy isolated perf-onboarding-backend & perf-onboarding-frontend
bash "${SCRIPT_DIR}/gcp-redeploy-backend.sh"
bash "${SCRIPT_DIR}/gcp-redeploy-frontend.sh"

BACKEND_URL="$(gcloud run services describe "${BACKEND_SERVICE}" --project="${PROJECT}" --region="${REGION}" --format='value(status.url)')"
FRONTEND_URL="$(gcloud run services describe "${FRONTEND_SERVICE}" --project="${PROJECT}" --region="${REGION}" --format='value(status.url)')"

cat > /tmp/perf-gcp-endpoints.json <<EOF
{
  "project": "${PROJECT}",
  "region": "${REGION}",
  "sqlInstance": "${SQL_INSTANCE}",
  "backendService": "${BACKEND_SERVICE}",
  "frontendService": "${FRONTEND_SERVICE}",
  "backendUrl": "${BACKEND_URL}",
  "frontendUrl": "${FRONTEND_URL}",
  "provisionedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF
cat /tmp/perf-gcp-endpoints.json
