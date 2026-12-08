#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT="${GCP_PROJECT:-ptonboard-dev}"
REGION="${GCP_REGION:-us-west3}"
SQL_INSTANCE="${PERF_SQL_INSTANCE:-perf-ptonboard-mysql}"
BACKEND_SERVICE="${PERF_BACKEND_SERVICE:-perf-onboarding-backend}"
FRONTEND_SERVICE="${PERF_FRONTEND_SERVICE:-perf-onboarding-frontend}"

if [[ "${SQL_INSTANCE}" != perf-* ]] || [[ "${BACKEND_SERVICE}" != perf-* ]] || [[ "${FRONTEND_SERVICE}" != perf-* ]]; then
  echo "SAFETY STOP: Refusing to delete non-perf resource" >&2
  exit 1
fi

echo "[gcp-teardown] Recording stop cost summary..."
node "${SCRIPT_DIR}/gcp-cost-guard.mjs" record-stop || true

for svc in "${FRONTEND_SERVICE}" "${BACKEND_SERVICE}"; do
  if gcloud run services describe "${svc}" --project="${PROJECT}" --region="${REGION}" >/dev/null 2>&1; then
    echo "[gcp-teardown] Deleting Cloud Run service ${svc} ..."
    gcloud run services delete "${svc}" --project="${PROJECT}" --region="${REGION}" --quiet
  fi
done

if gcloud sql instances describe "${SQL_INSTANCE}" --project="${PROJECT}" >/dev/null 2>&1; then
  echo "[gcp-teardown] Deleting Cloud SQL instance ${SQL_INSTANCE} ..."
  gcloud sql instances delete "${SQL_INSTANCE}" --project="${PROJECT}" --quiet
fi

for pkg in "${BACKEND_SERVICE}" "${FRONTEND_SERVICE}"; do
  repo_pkg="${REGION}-docker.pkg.dev/${PROJECT}/cloud-run-source-deploy/${pkg}"
  echo "[gcp-teardown] Cleaning artifact images under ${repo_pkg} ..."
  while IFS= read -r digest; do
    [[ -z "${digest}" ]] && continue
    gcloud artifacts docker images delete "${repo_pkg}@${digest}" --delete-tags --quiet || true
  done < <(gcloud artifacts docker images list "${repo_pkg}" --include-tags --format='value(DIGEST)' 2>/dev/null || true)
done

rm -f /tmp/perf-gcp-secrets.env /tmp/perf-gcp-endpoints.json /tmp/perf-gcp-proxy.log

echo "[gcp-teardown] Verifying zero perf-* resources remain..."
REMAIN_SQL="$(gcloud sql instances list --project="${PROJECT}" --filter='name~^perf-' --format='value(name)')"
REMAIN_RUN="$(gcloud run services list --project="${PROJECT}" --region="${REGION}" --filter='metadata.name~^perf-' --format='value(metadata.name)')"
echo "Remaining SQL: ${REMAIN_SQL:-NONE}"
echo "Remaining Cloud Run: ${REMAIN_RUN:-NONE}"
if [[ -n "${REMAIN_SQL}" ]] || [[ -n "${REMAIN_RUN}" ]]; then
  echo "[gcp-teardown] ERROR: Residual perf-* resources detected!" >&2
  exit 1
fi
echo "[gcp-teardown] COMPLETE: All temporary Option A GCP resources retired."
