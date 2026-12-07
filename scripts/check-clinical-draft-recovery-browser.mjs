import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Local synthetic fixture only: actual browser storage/crypto and actual server
// decryption, with explicit test identity/authorization. No application login,
// production database, signed note, model, or external service is contacted.
process.env.SKIP_DB_CONNECT = '1';
process.env.SKIP_CLINICAL_DB_CONNECT = '1';
const { publicDraftRecoveryKey, unlockDraftRecovery } = await import('../backend/src/services/clinicalDraftRecovery.service.js');
const { normalizeRecoveryScope, stableRecoveryJson } = await import('../backend/src/utils/clinicalDraftRecoveryContract.js');
const { chromium } = await import(process.env.AURICWELL_PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await mkdtemp(path.join(tmpdir(), 'aw-p03-browser-'));
const privateKey = generateKeyPairSync('rsa', { modulusLength: 3072 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const env = { CLINICAL_DRAFT_RECOVERY_ENABLED: 'true', CLINICAL_DRAFT_RECOVERY_ACTIVE_KEY_ID: 'synthetic-v1',
  CLINICAL_DRAFT_RECOVERY_KEYS_JSON: JSON.stringify({ 'synthetic-v1': privateKey }) };
const scope = { userId: 7, agencyId: 2, clientId: 10, draftId: 51, clinicalSessionId: 20, officeEventId: null, toolId: 'progress' };
const originalRevision = 'a'.repeat(64);
let revision = originalRevision, authorized = true, context;
const receipt = { syntheticOnly: true, actualIndexedDB: true, actualWebCrypto: true, actualServerCrypto: true,
  policyAndIdentity: 'synthetic fixtures', fullApplicationBrowserAcceptance: false, checks: [], passed: false };
const check = (name, details = {}) => { receipt.checks.push({ name, passed: true, ...details }); console.log(JSON.stringify({ check: name, passed: true })); };
const api = async req => { let input = ''; for await (const chunk of req) { input += chunk; if (input.length > 2 * 1024 * 1024) throw Error('Fixture body too large'); } return JSON.parse(input || '{}'); };
const authorize = async (_user, value) => {
  if (!authorized || stableRecoveryJson(normalizeRecoveryScope(value)) !== stableRecoveryJson(scope)) throw Object.assign(new Error('Synthetic access revoked.'), { status: 403, code: 'CLINICAL_RECOVERY_SCOPE_CHANGED' });
  return { scope, currentRevision: revision };
};
const html = `<!doctype html><meta charset="utf-8"><title>Synthetic draft recovery test</title><script type="module">
import {createClinicalDraftRecovery,createIndexedDBRecoveryStore} from '/clinicalDraftRecovery.js';
window.api={post:async(url,body)=>{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw Object.assign(new Error(data.message),{code:data.code,status:r.status});return {data};}};
window.scope=${JSON.stringify(scope)};window.createRecovery=()=>createClinicalDraftRecovery({api:window.api});
window.rawStore=createIndexedDBRecoveryStore();window.vault=window.createRecovery();window.fixtureReady=true;
</script>`;
const server = createServer(async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET' && req.url === '/') { res.setHeader('Content-Type', 'text/html'); return res.end(html); }
    if (req.method === 'GET' && ['/clinicalDraftRecovery.js', '/clinicalDraftRecoveryContract.js'].includes(req.url)) {
      res.setHeader('Content-Type', 'text/javascript');
      return res.end(await readFile(path.join(root, 'frontend/src/utils', req.url.slice(1))));
    }
    const body = await api(req);
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/clinical-notes/recovery/key') { await authorize({ id: 7 }, body.scope); return res.end(JSON.stringify(publicDraftRecoveryKey(env))); }
    if (req.url === '/clinical-notes/recovery/unlock') return res.end(JSON.stringify(await unlockDraftRecovery({ user: { id: 7 }, ...body }, { env, authorize })));
    res.writeHead(404); res.end('{}');
  } catch (error) { res.writeHead(error.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: error.message, code: error.code })); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const launch = () => chromium.launchPersistentContext(profile, { executablePath: process.env.AURICWELL_CHROMIUM || undefined,
  headless: true, timeout: 20000, args: ['--no-sandbox', '--disable-dev-shm-usage'], viewport: { width: 1100, height: 800 } });
const open = async () => { const page = await context.newPage(); await page.goto(origin); await page.waitForFunction(() => window.fixtureReady); return page; };
try {
  context = await launch(); let page = await open();
  receipt.browserVersion = context.browser().version();
  await page.evaluate(async baseRevision => { await vault.prepare(scope); window.first = await vault.save(scope, { inputText: 'Synthetic online draft', sections: { Narrative: 'Initial text' } }, { baseRevision }); }, originalRevision);
  let raw = await page.evaluate(() => rawStore.list());
  assert.equal(raw.length, 1); assert(!JSON.stringify(raw).includes('Synthetic online draft')); assert(!JSON.stringify(raw).includes('clientId'));
  check('IndexedDB contains ciphertext and opaque indexes, without authored text or clear scope IDs');
  await context.setOffline(true);
  await page.evaluate(async baseRevision => { window.offline = await vault.save(scope, { inputText: 'Synthetic UNSENT offline narrative — café', sections: { Narrative: 'Never transmitted' }, smartNotes: { answer: 'Unsent guided response' } }, { baseRevision }); }, originalRevision);
  assert.equal((await page.evaluate(() => rawStore.list())).length, 1);
  check('Previously prepared public key encrypts and commits newer text while the browser is offline');
  const cdp = await context.newCDPSession(page);
  const crashed = page.waitForEvent('crash', { timeout: 10000 });
  void cdp.send('Page.crash').catch(() => {});
  await crashed;
  await context.close().catch(() => {}); context = null;
  context = await launch(); page = await open();
  const restored = await page.evaluate(async () => { window.copies = await vault.list(scope); return vault.unlock(scope, copies[0]); });
  assert.equal(restored.snapshot.inputText, 'Synthetic UNSENT offline narrative — café');
  assert.equal(restored.snapshot.smartNotes.answer, 'Unsent guided response'); assert.equal(restored.requiresReview, true);
  check('Renderer crash and browser profile reopen recover the exact offline narrative and guided answers');
  revision = 'b'.repeat(64);
  assert.equal((await page.evaluate(() => vault.unlock(scope, copies[0]))).serverChanged, true);
  check('A changed server revision is reported for explicit reconciliation');
  assert.deepEqual(await page.evaluate(() => vault.list({ ...scope, userId: 8 })), []);
  assert.deepEqual(await page.evaluate(() => vault.list({ ...scope, agencyId: 3 })), []);
  assert.deepEqual(await page.evaluate(() => vault.list({ ...scope, clientId: 11 })), []);
  check('Other actors, tenants, and clients cannot discover the saved copy');
  await page.evaluate(() => vault.list(scope));
  const tampered = await page.evaluate(async () => { const copy=structuredClone(copies[0]);copy.envelope.ciphertext=(copy.envelope.ciphertext[0]==='A'?'B':'A')+copy.envelope.ciphertext.slice(1);try{await vault.unlock(scope,copy);return null;}catch(e){return e.code;} });
  assert.equal(tampered, 'CLINICAL_RECOVERY_INVALID');
  assert.equal((await page.evaluate(() => vault.list(scope))).length, 1);
  check('Tampered ciphertext is rejected and the stored original remains');
  authorized = false;
  assert.equal(await page.evaluate(async () => { try { await vault.unlock(scope,copies[0]);return null; } catch(e) { return e.status; } }), 403);
  authorized = true;
  check('Access revocation prevents online unlock without deleting the device copy');
  const ack = await page.evaluate(async baseRevision => {
    await vault.prepare(scope);const earlier=await vault.save(scope,{inputText:'Earlier pending text'},{baseRevision});
    const later=await vault.save(scope,{inputText:'Newer still-unsent text'},{baseRevision});
    const removed=await vault.acknowledge(scope,earlier.id);const current=await vault.list(scope);
    return {removed,newerPresent:current.some(row=>row.id===later.id)};
  }, revision);
  assert.equal(ack.removed, false); assert.equal(ack.newerPresent, true);
  check('A late server acknowledgment cannot delete newer unsent text');
  const second = await open();
  await second.evaluate(async baseRevision => { await vault.prepare(scope);window.own=await vault.save(scope,{inputText:'Second window independent text'},{baseRevision}); }, revision);
  assert.equal((await page.evaluate(() => vault.list(scope))).length, 3);
  check('Independent browser windows retain separate recovery copies');
  const capacity = await page.evaluate(async baseRevision => {
    const created=[];let code=null;
    for(let i=0;i<10;i++){const other=createRecovery();await other.prepare(scope);try{created.push(await other.save(scope,{inputText:'Synthetic extra window '+i},{baseRevision}));}catch(e){code=e.code;break;}}
    return {code,count:(await vault.list(scope)).length};
  }, revision);
  assert.equal(capacity.code,'CLINICAL_RECOVERY_CAPACITY');assert.equal(capacity.count,8);
  check('Full recovery capacity rejects new copies without silently evicting existing work');
  const beforeDiscard = await page.evaluate(() => vault.list(scope));
  await page.evaluate(id => vault.discard(scope,id), beforeDiscard[0].id);
  assert.equal((await page.evaluate(() => vault.list(scope))).length, 7);
  check('An explicit discard removes only the selected copy');
  receipt.passed = true;
} catch (error) { receipt.error = String(error.message); process.exitCode = 1; }
finally {
  await context?.close().catch(() => {});
  await new Promise(resolve => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
  if (process.env.AURICWELL_RECOVERY_BROWSER_OUTPUT) await writeFile(process.env.AURICWELL_RECOVERY_BROWSER_OUTPUT, JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt));
  for (const module of ['../backend/src/config/database.js', '../backend/src/config/clinicalDatabase.js']) {
    const { default: pool } = await import(module); await pool.end();
  }
}
