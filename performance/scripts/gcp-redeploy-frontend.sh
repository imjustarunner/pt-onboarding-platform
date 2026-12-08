#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

PROJECT="${GCP_PROJECT:-ptonboard-dev}"
REGION="${GCP_REGION:-us-west3}"
SERVICE_NAME="${PERF_FRONTEND_SERVICE:-perf-onboarding-frontend}"
BACKEND_SERVICE="${PERF_BACKEND_SERVICE:-perf-onboarding-backend}"
SA_EMAIL="${PERF_RUN_SA:-378990906760-compute@developer.gserviceaccount.com}"
IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT}/cloud-run-source-deploy/${SERVICE_NAME}:perf-$(date +%Y%m%d%H%M%S)"

node "${SCRIPT_DIR}/gcp-cost-guard.mjs" check-live --project "${PROJECT}" --region "${REGION}"

BACKEND_URL="$(gcloud run services describe "${BACKEND_SERVICE}" --project="${PROJECT}" --region="${REGION}" --format='value(status.url)')"
if [[ -z "${BACKEND_URL}" ]]; then
  echo "Backend service ${BACKEND_SERVICE} URL not found" >&2
  exit 1
fi

CTX_DIR="$(mktemp -d /tmp/perf-gcp-ctx-frontend.XXXXXX)"
cleanup() { rm -rf "${CTX_DIR}"; }
trap cleanup EXIT

echo "[gcp-redeploy-frontend] Staging frontend build context in ${CTX_DIR} ..."
mkdir -p "${CTX_DIR}/frontend/public" "${CTX_DIR}/performance/docker"
rsync -a \
  --exclude='/node_modules' --exclude='/dist' --exclude='/dist-*' \
  --exclude='/public' --exclude='/ios' --exclude='/android' --exclude='__tests__' \
  "${REPO_ROOT}/frontend/" "${CTX_DIR}/frontend/"
node --input-type=module -e "
import fs from 'node:fs';
import path from 'node:path';
const srcRoot = '${REPO_ROOT}/frontend';
const pubSrc = path.join(srcRoot, 'public');
const pubDst = '${CTX_DIR}/frontend/public';
function copyRel(rel) {
  const s = path.join(pubSrc, rel);
  const d = path.join(pubDst, rel);
  if (!fs.existsSync(s) || !fs.statSync(s).isFile()) return;
  fs.mkdirSync(path.dirname(d), { recursive: true });
  fs.copyFileSync(s, d);
}
for (const ent of fs.readdirSync(pubSrc, { withFileTypes: true })) {
  if (ent.isFile() && !ent.name.startsWith('TrophyCase')) copyRel(ent.name);
}
function scanFile(p) {
  const txt = fs.readFileSync(p, 'utf8');
  for (const m of txt.matchAll(/(?:src|href|url)\\s*(?:=|\\()\\s*['\\\"]?(\\/[^'\\\"\\s)>]+)/g)) {
    const clean = m[1].split('?')[0].split('#')[0];
    if (clean.length > 1) copyRel(clean.slice(1));
  }
}
function walk(d) {
  for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, ent.name);
    if (ent.isDirectory()) { if (ent.name !== '__tests__') walk(p); }
    else if (/\\.(vue|js|ts|css|html)$/.test(ent.name)) scanFile(p);
  }
}
walk(path.join(srcRoot, 'src'));
scanFile(path.join(srcRoot, 'index.html'));
if (fs.existsSync(path.join(pubSrc, 'branding'))) {
  for (const f of fs.readdirSync(path.join(pubSrc, 'branding'))) {
    if (/\\.(png|svg|webp|jpg|ico)$/i.test(f)) copyRel(path.join('branding', f));
  }
}
"
cp "${REPO_ROOT}/performance/docker/Dockerfile.perf-frontend" "${CTX_DIR}/Dockerfile"
cp "${REPO_ROOT}/performance/docker/nginx-perf.conf.template" "${CTX_DIR}/performance/docker/"

cat > "${CTX_DIR}/.gcloudignore" <<'EOF'
node_modules/
dist/
*.log
.DS_Store
EOF

cat > "${CTX_DIR}/cloudbuild.yaml" <<EOF
steps:
  - name: 'gcr.io/cloud-builders/docker'
    args: ['build', '--build-arg', 'VITE_API_URL=/api', '--build-arg', 'VITE_APP_BUILD_ID=perf-eval', '-t', '${IMAGE_URI}', '.']
images:
  - '${IMAGE_URI}'
options:
  machineType: E2_HIGHCPU_32
  logging: CLOUD_LOGGING_ONLY
EOF

echo "[gcp-redeploy-frontend] Building ${IMAGE_URI} in Cloud Build ..."
gcloud builds submit "${CTX_DIR}" \
  --project="${PROJECT}" \
  --region="${REGION}" \
  --config="${CTX_DIR}/cloudbuild.yaml" \
  --quiet

echo "[gcp-redeploy-frontend] Deploying ${SERVICE_NAME} -> backend ${BACKEND_URL} ..."
gcloud run deploy "${SERVICE_NAME}" \
  --project="${PROJECT}" \
  --region="${REGION}" \
  --platform=managed \
  --image="${IMAGE_URI}" \
  --no-invoker-iam-check \
  --service-account="${SA_EMAIL}" \
  --cpu=1 \
  --memory=256Mi \
  --concurrency=80 \
  --min-instances=0 \
  --max-instances=2 \
  --timeout=60 \
  --set-env-vars="PERF_BACKEND_ORIGIN=${BACKEND_URL}" \
  --quiet

FRONTEND_URL="$(gcloud run services describe "${SERVICE_NAME}" --project="${PROJECT}" --region="${REGION}" --format='value(status.url)')"

# Sync backend CORS_ORIGIN and FRONTEND_URL with deployed frontend URL
gcloud run services update "${BACKEND_SERVICE}" \
  --project="${PROJECT}" \
  --region="${REGION}" \
  --update-env-vars="CORS_ORIGIN=${FRONTEND_URL},FRONTEND_URL=${FRONTEND_URL}" \
  --quiet

echo "[gcp-redeploy-frontend] READY: ${FRONTEND_URL} (proxying /api -> ${BACKEND_URL})"
