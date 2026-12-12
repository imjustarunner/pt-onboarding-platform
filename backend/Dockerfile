# Use Docker Official Images; CI configures the Google mirror with Docker Hub fallback.
# Multi-stage Dockerfile for Google Cloud Run
# Stage 1: Build frontend
# Use Node 18 to match repo engines (reduces CI inconsistencies).
FROM node:18-alpine AS frontend-builder

# Install and Build Frontend
WORKDIR /app/frontend

# Copy frontend package files first (for better layer caching)
COPY frontend/package*.json ./

# Install dependencies without running postinstall scripts yet.
# frontend/package.json postinstall triggers a build, which needs index.html copied first.
# Use retry/backoff to tolerate transient npm registry/network resets in CI.
RUN npm config set fetch-retries 5 && \
    npm config set fetch-retry-mintimeout 20000 && \
    npm config set fetch-retry-maxtimeout 120000 && \
    for attempt in 1 2 3; do \
      npm ci --ignore-scripts && break; \
      echo "npm ci (frontend) failed on attempt ${attempt}; retrying..." >&2; \
      if [ "${attempt}" -eq 3 ]; then exit 1; fi; \
      sleep $((attempt * 15)); \
    done

# Copy all frontend files (including index.html)
# Copy index.html first explicitly to ensure it's present
COPY frontend/index.html ./
# Copy the rest of frontend files
COPY frontend/ ./

# Build argument for API URL (relative path since frontend and backend are same origin)
ARG VITE_APP_BUILD_ID=dev
ENV VITE_APP_BUILD_ID=$VITE_APP_BUILD_ID
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
ARG VITE_RECAPTCHA_SITE_KEY=""
ARG VITE_RECAPTCHA_USE_ENTERPRISE=false
ENV VITE_RECAPTCHA_SITE_KEY=$VITE_RECAPTCHA_SITE_KEY
ENV VITE_RECAPTCHA_USE_ENTERPRISE=$VITE_RECAPTCHA_USE_ENTERPRISE

# Vite chunk rendering needs more heap than Node's default in constrained CI builders.
ENV NODE_OPTIONS=--max-old-space-size=8192

# Verify index.html exists and show directory structure before building
RUN echo "=== Verifying frontend structure ===" && \
    node -v && npm -v && \
    ls -la && \
    test -f index.html || (echo "ERROR: index.html not found!" && ls -la && exit 1) && \
    echo "✓ index.html found" && \
    echo "=== Frontend files ===" && \
    ls -la src/ 2>/dev/null || echo "src/ directory check" && \
    echo "=== Ready to build ==="

# Build the frontend
# Run Vite from within /app/frontend so index.html is always in the root.
# Keep the invocation minimal to avoid any CI arg-mangling/unknown-option issues.
RUN echo "=== Building frontend (vite) ===" && \
    pwd && \
    ls -la && \
    test -f index.html || (echo "ERROR: index.html missing before build!" && exit 1) && \
    npx vite build

# Switch back to app root for copying
WORKDIR /app

# Stage 2: Backend with embedded frontend
FROM node:22-alpine

WORKDIR /app

# Install Chromium (for Puppeteer) and Ghostscript (for post-merge PDF
# compression of intake packets — see services/pdfCompression.service.js).
# Chromium prevents Puppeteer from downloading its own bundled browser at npm
# install time (saves ~170MB and build time). Ghostscript is used ONLY on the
# final merged bundle buffer before it's uploaded to storage; individual
# signed template PDFs stay byte-identical (their storage paths and hashes
# are referenced elsewhere in the codebase and must not change).
RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont \
    ghostscript \
    && rm -rf /var/cache/apk/*

# Set environment variable to skip Puppeteer's Chromium download
ENV PUPPETEER_SKIP_DOWNLOAD=true

# Alpine's chromium package installs /usr/bin/chromium. The app and older
# images look for chromium-browser — keep both paths working.
RUN if [ -x /usr/bin/chromium ] && [ ! -e /usr/bin/chromium-browser ]; then \
      ln -sf /usr/bin/chromium /usr/bin/chromium-browser; \
    fi && \
    (ls -l /usr/bin/chromium /usr/bin/chromium-browser || true)

ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser

# Set production environment variables
ENV NODE_ENV=production
ENV PORT=8080
ENV CORS_ORIGIN=https://onboarding-frontend-378990906760.us-west3.run.app

# Copy backend package files
COPY backend/package*.json ./

# Install backend dependencies (production only) with the same retry strategy.
RUN npm config set fetch-retries 5 && \
    npm config set fetch-retry-mintimeout 20000 && \
    npm config set fetch-retry-maxtimeout 120000 && \
    for attempt in 1 2 3; do \
      npm ci --only=production && break; \
      echo "npm ci (backend) failed on attempt ${attempt}; retrying..." >&2; \
      if [ "${attempt}" -eq 3 ]; then exit 1; fi; \
      sleep $((attempt * 15)); \
    done

# Copy backend source code
COPY backend/src ./src

# Backend imports shared pure-JS catalogs from frontend/src/navigation/ at
# module load time (no Vue — safe to run in Node). The relative paths resolve
# to /frontend/src/navigation/... in Docker (src lives at /app/src, not the
# monorepo root). Without this COPY the full import chain fails and bootstrap
# stays permanently on 503 "Server is loading". Copy the whole directory so
# any future files added there are included automatically.
COPY frontend/src/navigation/ /frontend/src/navigation/
COPY frontend/src/utils/hireOnboardingProgress.js frontend/src/utils/diagnosisContent.js /frontend/src/utils/
# Narriva shares pure documentation rules with the frontend. Copy their complete
# import graph into the matching runtime path; none of these modules uses Vue.
COPY frontend/src/utils/csNoteBuild.js frontend/src/utils/noteAidMseCatalog.js frontend/src/utils/noteAidMseHistory.js frontend/src/utils/treatmentGoalAchievement.js frontend/src/utils/treatmentGoalIdentity.js frontend/src/utils/clientCommunicationPages.js frontend/src/utils/treatmentPlanEncounterEligibility.js frontend/src/utils/narrivaObjectiveReview.js frontend/src/utils/narrivaIdentifierMatches.js frontend/src/utils/narrivaProgressContext.js frontend/src/utils/confidentialAttestation.js frontend/src/utils/clinicalEncounterRequirements.js frontend/src/utils/diagnosticCriteriaReview.js frontend/src/utils/clinicalNoteRecordSections.js frontend/src/utils/clinicalSupervisorFeedback.js /frontend/src/utils/
COPY frontend/src/config/teachingTools/ /frontend/src/config/teachingTools/
COPY frontend/src/utils/treatmentPlanPathway.js frontend/src/utils/intakeEventAcknowledgment.js /frontend/src/utils/
COPY frontend/src/utils/treatmentPlanSections.js /frontend/src/utils/
# Care-setting status validation shares the chart UI's pure-JS dependency chain.
COPY frontend/src/utils/clientCareStatus.js frontend/src/utils/clientRosterContext.js frontend/src/utils/schoolClientStatusDisplay.js frontend/src/utils/intakeShowIf.js /frontend/src/utils/
COPY frontend/src/config/clinicalInterventionSeed.js /frontend/src/config/clinicalInterventionSeed.js
# Mark these files as ES modules so Node resolves named exports correctly.
# Without this, Node treats the .js files as CommonJS and named imports fail.
RUN echo '{"type":"module"}' > /frontend/package.json
COPY frontend/src/constants/enrollmentFollowup.js /frontend/src/constants/enrollmentFollowup.js

# Copy database migrations (run automatically on startup via bootstrap.js)
COPY database/migrations ./database/migrations
COPY database/clinical_migrations ./database/clinical_migrations

# Offline Hogwarts demo zip templates (README, local Node server, start scripts)
COPY tools/hogwarts-offline-demo ./tools/hogwarts-offline-demo

# Copy bundled uploads (icons/logos/user photos) for fallback serving.
# Note: Cloud Run filesystem is ephemeral, but these baked-in assets are available
# across instances and are helpful when GCS keys are missing/misconfigured.
COPY backend/uploads ./uploads

# Focus Music catalog (streamed via /api/focus-music/*; not in frontend dist).
COPY assets/focus-music ./assets/focus-music

# Packet covers / print chrome (ITSCO school vs office, NLU intake cover).
COPY assets/PrintingAssets ./assets/PrintingAssets

# Copy built frontend from builder stage to public directory
COPY --from=frontend-builder /app/frontend/dist ./public

# Verify public directory and index.html exist (fail build if missing)
RUN echo "Verifying public directory..." && \
    ls -la public/ || (echo "ERROR: public/ directory not found!" && exit 1) && \
    echo "=== Contents of public/ ===" && \
    find public -type f || echo "No files found in public/" && \
    test -f public/index.html || (echo "ERROR: public/index.html not found!" && ls -la public/ && exit 1) && \
    echo "Verified: public/index.html exists"

# Expose port (Cloud Run will set PORT env var, typically 8080)
EXPOSE 8080

# Start via bootstrap: listen on PORT immediately, then load full app (avoids Cloud Run startup timeout)
CMD ["node", "src/bootstrap.js"]
