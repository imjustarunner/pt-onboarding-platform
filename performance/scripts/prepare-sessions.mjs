#!/usr/bin/env node
/**
 * Authenticates synthetic benchmark users through the real POST /api/auth/login
 * endpoint and stores ephemeral session tokens/cookies for k6 & Playwright.
 * Never mints JWTs directly from secrets.
 */
import fs from 'node:fs/promises';

const BASE_URL = (process.env.PERF_TARGET_URL || 'http://127.0.0.1:38080').replace(/\/$/, '');
const MANIFEST_PATH = process.env.PERF_SEED_MANIFEST || '/tmp/perf-seed-manifest.json';
const OUT_PATH = process.env.PERF_SESSIONS_FILE || '/tmp/perf-bench-sessions.json';
const PASSWORD = process.env.PERF_SYNTHETIC_PASSWORD || 'PerfBench!2026';

async function loginUser(user) {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: PASSWORD })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Login failed for ${user.email}: HTTP ${res.status} ${JSON.stringify(body)}`);
  }
  const setCookie = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);
  const authCookie = setCookie.find((c) => c.startsWith('authToken=')) || '';
  const cookieToken = authCookie.split(';')[0]?.slice('authToken='.length) || '';
  const token = body.token || cookieToken;
  if (!token) {
    throw new Error(`No token returned for ${user.email}`);
  }
  return { id: user.id, email: user.email, role: user.role, agencyIds: user.agencyIds || [], token };
}

async function main() {
  const manifest = JSON.parse(await fs.readFile(MANIFEST_PATH, 'utf8'));
  const users = manifest.users || [];
  if (!users.length) throw new Error('No users found in seed manifest');

  const sessions = [];
  // Log in sequentially/small batches of 5 to avoid overwhelming bcrypt on startup
  for (let i = 0; i < users.length; i += 5) {
    const batch = users.slice(i, i + 5);
    const settled = await Promise.all(batch.map(loginUser));
    sessions.push(...settled);
  }

  const alpha = (manifest.agencies || []).find((a) => a.slug === 'perf-practice-alpha');
  const beta = (manifest.agencies || []).find((a) => a.slug === 'perf-practice-beta');
  const gamma = (manifest.agencies || []).find((a) => a.slug === 'perf-practice-gamma');
  const plotline = (manifest.agencies || []).find((a) => a.slug === 'perf-plotline-org');
  const schools = (manifest.agencies || []).filter((a) => a.organization_type === 'school');

  const out = {
    createdAt: new Date().toISOString(),
    targetUrl: BASE_URL,
    alphaAgencyId: alpha?.id || null,
    betaAgencyId: beta?.id || null,
    gammaAgencyId: gamma?.id || null,
    plotlineAgencyId: plotline?.id || null,
    schoolSlugs: schools.map((s) => s.slug),
    conversationIds: manifest.sampleConversationIds || [],
    sessions
  };

  await fs.writeFile(OUT_PATH, JSON.stringify(out, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ ok: true, targetUrl: BASE_URL, sessionCount: sessions.length, outPath: OUT_PATH }));
}

main().catch((err) => {
  console.error('[prepare-sessions] FATAL:', err.message);
  process.exit(1);
});
