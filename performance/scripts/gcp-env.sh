#!/usr/bin/env bash
set -euo pipefail

export CLOUDSDK_CORE_DISABLE_PROMPTS=1
export PERF_PROJECT="${PERF_PROJECT:-ptonboard-dev}"
export PERF_REGION="${PERF_REGION:-us-west3}"
export PERF_ZONE="${PERF_ZONE:-us-west3-b}"

export PERF_SQL_INSTANCE="${PERF_SQL_INSTANCE:-perf-ptonboard-mysql}"
export PERF_SQL_CONN="${PERF_PROJECT}:${PERF_REGION}:${PERF_SQL_INSTANCE}"
export PERF_SQL_TIER="${PERF_SQL_TIER:-db-custom-2-8192}"
export PERF_SQL_DISK_GB="${PERF_SQL_DISK_GB:-147}"

export PERF_DB_MAIN="${PERF_DB_MAIN:-perf_onboarding_main}"
export PERF_DB_CLINICAL="${PERF_DB_CLINICAL:-perf_onboarding_clinical}"
export PERF_DB_USER="${PERF_DB_USER:-perf_app}"

export PERF_BACKEND_SVC="${PERF_BACKEND_SVC:-perf-onboarding-backend}"
export PERF_FRONTEND_SVC="${PERF_FRONTEND_SVC:-perf-onboarding-frontend}"
export PERF_IMAGE_REPO="us-west3-docker.pkg.dev/${PERF_PROJECT}/onboarding-backend/onboarding-backend"
export PERF_SECRETS_FILE="${PERF_SECRETS_FILE:-/tmp/perf-gcp-secrets.env}"
export PERF_STATE_FILE="${PERF_STATE_FILE:-/tmp/perf-gcp-campaign-state.json}"

assert_perf_isolation_names() {
  case "${PERF_SQL_INSTANCE}" in
    perf-*) ;;
    *) echo "FATAL: PERF_SQL_INSTANCE must start with perf- (got ${PERF_SQL_INSTANCE})" >&2; exit 1 ;;
  esac
  case "${PERF_BACKEND_SVC}" in
    perf-*) ;;
    *) echo "FATAL: PERF_BACKEND_SVC must start with perf- (got ${PERF_BACKEND_SVC})" >&2; exit 1 ;;
  esac
  case "${PERF_DB_MAIN}" in
    *perf*) ;;
    *) echo "FATAL: PERF_DB_MAIN must contain perf (got ${PERF_DB_MAIN})" >&2; exit 1 ;;
  esac
  case "${PERF_DB_CLINICAL}" in
    *perf*) ;;
    *) echo "FATAL: PERF_DB_CLINICAL must contain perf (got ${PERF_DB_CLINICAL})" >&2; exit 1 ;;
  esac
  if [[ "${PERF_SQL_INSTANCE}" == "ptonboard-mysql" || "${PERF_BACKEND_SVC}" == "onboarding-backend" || "${PERF_FRONTEND_SVC}" == "onboarding-frontend" ]]; then
    echo "FATAL: Refusing production resource names" >&2
    exit 1
  fi
}
