#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

PROJECT="${GCP_PROJECT:-ptonboard-dev}"
REGION="${GCP_REGION:-us-west3}"
SQL_INSTANCE="${PERF_SQL_INSTANCE:-perf-ptonboard-mysql}"
SQL_CONN_NAME="${PROJECT}:${REGION}:${SQL_INSTANCE}"
SERVICE_NAME="${PERF_BACKEND_SERVICE:-perf-onboarding-backend}"
SA_EMAIL="${PERF_RUN_SA:-378990906760-compute@developer.gserviceaccount.com}"
IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT}/cloud-run-source-deploy/${SERVICE_NAME}:perf-$(date +%Y%m%d%H%M%S)"

SECRETS_FILE="/tmp/perf-gcp-secrets.env"
if [[ ! -f "${SECRETS_FILE}" ]]; then
  echo "Missing ${SECRETS_FILE}; run gcp-provision.sh first." >&2
  exit 1
fi
# shellcheck disable=SC1090
source "${SECRETS_FILE}"

# Enforce budget/TTL guard before building or deploying
node "${SCRIPT_DIR}/gcp-cost-guard.mjs" check-live --project "${PROJECT}" --region "${REGION}"

CTX_DIR="$(mktemp -d /tmp/perf-gcp-ctx-backend.XXXXXX)"
cleanup() { rm -rf "${CTX_DIR}" 2>/dev/null || true; }
trap cleanup EXIT

echo "[gcp-redeploy-backend] Staging minimal backend context in ${CTX_DIR} ..."
mkdir -p "${CTX_DIR}/backend/src" "${CTX_DIR}/frontend/src" "${CTX_DIR}/database"
cp "${REPO_ROOT}/backend/package.json" "${REPO_ROOT}/backend/package-lock.json" "${CTX_DIR}/backend/"
cp -RL "${REPO_ROOT}/backend/src/." "${CTX_DIR}/backend/src/"
rm -rf "${CTX_DIR}/backend/src/__tests__" "${CTX_DIR}/backend/src/scripts"
for sub in navigation config constants utils; do
  if [[ -d "${REPO_ROOT}/frontend/src/${sub}" ]]; then
    cp -R "${REPO_ROOT}/frontend/src/${sub}" "${CTX_DIR}/frontend/src/"
  fi
done
cp -R "${REPO_ROOT}/database/migrations" "${CTX_DIR}/database/"
cp -R "${REPO_ROOT}/database/clinical_migrations" "${CTX_DIR}/database/"
cp "${REPO_ROOT}/performance/docker/Dockerfile.perf-backend" "${CTX_DIR}/Dockerfile"

cat > "${CTX_DIR}/.gcloudignore" <<'EOF'
node_modules/
*.log
.DS_Store
EOF

cat > "${CTX_DIR}/cloudbuild.yaml" <<EOF
steps:
  - name: 'gcr.io/cloud-builders/docker'
    args: ['build', '-t', '${IMAGE_URI}', '.']
images:
  - '${IMAGE_URI}'
options:
  logging: CLOUD_LOGGING_ONLY
EOF

echo "[gcp-redeploy-backend] Building ${IMAGE_URI} in Cloud Build ..."
gcloud builds submit "${CTX_DIR}" \
  --project="${PROJECT}" \
  --region="${REGION}" \
  --config="${CTX_DIR}/cloudbuild.yaml" \
  --quiet

CONCURRENCY="${PERF_CLOUD_CONCURRENCY:-16}"
MIN_SCALE="${PERF_CLOUD_MIN_SCALE:-1}"
MAX_SCALE="${PERF_CLOUD_MAX_SCALE:-1}"
CPU_LIMIT="${PERF_CLOUD_CPU:-1}"
MEM_LIMIT="${PERF_CLOUD_MEM:-4Gi}"
DB_POOL_LIMIT="${PERF_DB_CONNECTION_LIMIT:-20}"
CLIN_POOL_LIMIT="${PERF_CLINICAL_DB_CONNECTION_LIMIT:-10}"
DISABLE_BG="${PERF_DISABLE_BG_WORKERS:-0}"
ASYNC_SECEV="${PERF_ASYNC_SECURITY_EVIDENCE:-0}"
CACHE_CAPS="${PERF_CACHE_CAPABILITIES:-0}"
CACHE_AUTH="${PERF_CACHE_AUTH_USER:-0}"
PERF_BUILD_ID="${PERF_APP_BUILD_ID:-perf-eval-$(date +%H%M%S)}"

ENV_FILE="$(mktemp /tmp/perf-gcp-env.XXXXXX.yaml)"
trap 'rm -f "${ENV_FILE}" 2>/dev/null || true; cleanup' EXIT

FRONTEND_ORIGIN_VAL="${PERF_FRONTEND_URL:-https://perf-onboarding-frontend-placeholder.invalid}"
SELF_BACKEND_URL="$(gcloud run services describe "${SERVICE_NAME}" --project="${PROJECT}" --region="${REGION}" --format='value(status.url)' 2>/dev/null || true)"
AUTH_URL_VAL="${SELF_BACKEND_URL:-https://perf-onboarding-backend-init.a.run.app}/api/app-version"

cat > "${ENV_FILE}" <<EOF
NODE_ENV: "production"
NODE_OPTIONS: "--max-old-space-size=1536"
APP_BUILD_ID: "${PERF_BUILD_ID}"
PERF_ISOLATION_MODE: "1"
PERF_INSTRUMENTATION: "1"
PERF_DISABLE_BG_WORKERS: "${DISABLE_BG}"
PERF_ASYNC_SECURITY_EVIDENCE: "${ASYNC_SECEV}"
PERF_CACHE_CAPABILITIES: "${CACHE_CAPS}"
PERF_CACHE_AUTH_USER: "${CACHE_AUTH}"
STORAGE_TYPE: "local"
DB_HOST: "/cloudsql/${SQL_CONN_NAME}"
DB_PORT: "3306"
DB_NAME: "perf_onboarding_main"
DB_USER: "perf_user"
DB_PASSWORD: "${PERF_DB_PASSWORD}"
DB_CONNECTION_LIMIT: "${DB_POOL_LIMIT}"
DB_MAX_PREPARED_STATEMENTS: "8"
CLINICAL_DB_HOST: "/cloudsql/${SQL_CONN_NAME}"
CLINICAL_DB_PORT: "3306"
CLINICAL_DB_NAME: "perf_onboarding_clinical"
CLINICAL_DB_USER: "perf_user"
CLINICAL_DB_PASSWORD: "${PERF_DB_PASSWORD}"
CLINICAL_DB_CONNECTION_LIMIT: "${CLIN_POOL_LIMIT}"
CLINICAL_DB_MAX_PREPARED_STATEMENTS: "8"
CONVERSA_EMAIL_PROJECTION_WORKER: "false"
SCHEDULING_WORKER_AUTHORITY_URL: "${AUTH_URL_VAL}"
JWT_SECRET: "${PERF_JWT_SECRET}"
MFA_ENCRYPTION_KEY_BASE64: "${PERF_MFA_KEY}"
CLIENT_CHAT_ENCRYPTION_KEY_BASE64: "${PERF_CHAT_KEY}"
CORS_ORIGIN: "${FRONTEND_ORIGIN_VAL}"
FRONTEND_URL: "${FRONTEND_ORIGIN_VAL}"
EOF

echo "[gcp-redeploy-backend] Deploying ${SERVICE_NAME} (cpu=${CPU_LIMIT}, mem=${MEM_LIMIT}, concurrency=${CONCURRENCY}, min=${MIN_SCALE}, max=${MAX_SCALE}, dbPool=${DB_POOL_LIMIT}) ..."
gcloud run deploy "${SERVICE_NAME}" \
  --project="${PROJECT}" \
  --region="${REGION}" \
  --platform=managed \
  --image="${IMAGE_URI}" \
  --no-invoker-iam-check \
  --service-account="${SA_EMAIL}" \
  --add-cloudsql-instances="${SQL_CONN_NAME}" \
  --cpu="${CPU_LIMIT}" \
  --memory="${MEM_LIMIT}" \
  --concurrency="${CONCURRENCY}" \
  --min-instances="${MIN_SCALE}" \
  --max-instances="${MAX_SCALE}" \
  --no-cpu-throttling \
  --cpu-boost \
  --timeout=180 \
  --env-vars-file="${ENV_FILE}" \
  --quiet

BACKEND_URL="$(gcloud run services describe "${SERVICE_NAME}" --project="${PROJECT}" --region="${REGION}" --format='value(status.url)')"

# Ensure SCHEDULING_WORKER_AUTHORITY_URL points to actual live backend URL on initial deploy
if [[ -z "${SELF_BACKEND_URL}" ]]; then
  gcloud run services update "${SERVICE_NAME}" \
    --project="${PROJECT}" \
    --region="${REGION}" \
    --update-env-vars="SCHEDULING_WORKER_AUTHORITY_URL=${BACKEND_URL}/api/app-version" \
    --quiet
fi

echo "[gcp-redeploy-backend] Waiting for /readyz at ${BACKEND_URL}/readyz ..."
for i in $(seq 1 45); do
  if curl -fsS "${BACKEND_URL}/readyz" >/dev/null 2>&1; then
    echo "[gcp-redeploy-backend] READY: ${BACKEND_URL}"
    curl -fsS "${BACKEND_URL}/api/perf/metrics" | head -c 300
    echo ""
    exit 0
  fi
  sleep 2
done
echo "[gcp-redeploy-backend] WARNING: /readyz did not pass within 90s; check logs." >&2
exit 1
