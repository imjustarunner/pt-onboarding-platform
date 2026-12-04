#!/usr/bin/env node
// Scoped IAM identity only. Never authenticate as the requesting human.
import { execFileSync } from 'node:child_process';
const audience = 'https://plottwisthq.com/api/codex-assistant/payroll';
async function main() {
  const identity = process.env.CODEX_ASSISTANT_GOOGLE_SERVICE_ACCOUNT;
  if (!/^[a-z][a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(identity || '')) throw new Error('Configure the approved Codex Assistant Google service account.');
  const lookup = process.argv.includes('--lookup'), preflight = process.argv.includes('--preflight'), receipt = process.argv.includes('--receipt');
  let input = '';
  if (process.stdin.isTTY) throw new Error('Supply the payroll instructions as JSON on standard input.');
  for await (const part of process.stdin) { input += part; if (input.length > 10000) throw new Error('Payroll request is too large.'); }
  const request = JSON.parse(input);
  if (!lookup && typeof request.requestId !== 'string') throw new Error('Include a persistent requestId so retries cannot award twice.');
  const access = execFileSync(process.env.CODEX_ASSISTANT_GCLOUD || 'gcloud', ['auth', 'print-access-token', '--quiet'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 }).trim();
  const iam = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(identity)}:generateIdToken`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ audience, includeEmail: true }) });
  if (!iam.ok) throw new Error('Cloud IAM did not authorize the scoped payroll identity.');
  const token = (await iam.json()).token;
  if (!token) throw new Error('Cloud IAM returned no scoped identity token.');
  if (receipt && !/^[a-f\d-]{36}$/i.test(request.requestId || '')) throw new Error('Provide a valid request ID.');
  const target = receipt ? `${audience}/requests/${request.requestId}?${new URLSearchParams({ agencyId: String(request.agencyId) })}`
    : lookup ? `${audience}/lookup?${new URLSearchParams({ agencyId: String(request.agencyId), name: String(request.name || '') })}` : preflight ? `${audience}/preflight` : audience;
  const response = await fetch(target, { method: lookup || receipt ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(lookup || receipt ? {} : { body: JSON.stringify(request) }) });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error?.message || `Scoped payroll endpoint returned ${response.status}; review the same request ID before retrying.`);
  console.log(JSON.stringify(result));
}
main().catch(error => { console.error(error instanceof SyntaxError ? 'Provide valid JSON payroll instructions.' : error.message); process.exitCode = 1; });
