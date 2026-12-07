import { draftRow } from './draft.mjs';
import { enrollmentClinicalSource } from '../../../backend/src/utils/enrollmentClinicalSource.js';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';

const root = fileURLToPath(new URL('../../', import.meta.url));
const requireBackend = createRequire(new URL('../../../backend/package.json', import.meta.url));
const puppeteer = requireBackend('puppeteer');
const cacheDir = await mkdtemp(join(tmpdir(), 'clinical-integrity-vite-'));
const server = await createServer({ configFile: false, root, cacheDir, plugins: [vue()],
  resolve: { alias: { '@': join(root, 'src') } }, define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api') },
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, logLevel: 'error' });
let browser;
const receipts = [];
const posts = [];
const screenings = [];
const unexpectedWrites = [];
const blocked = [];
const errors = [];
let coveringPost;
let quickReviewAvailable = false;
let saveFails = true;
let conflictWrites = 0;
let saved;
const marker = 'Synthetic narrative edited before switching.';
function fixture(url, method, body) {
  const path = url.pathname;
  if(path==='/api/medical-billing/notes/86/sign' && method==='POST'){
    coveringPost=body;return {ok:true,signedAt:'2026-12-07T16:00:00Z',noteId:86};
  }
  if (path.endsWith('/clinical-notes/recent')) {
    const id = Number(url.searchParams.get('draftId'));
    const rows = [draftRow(511), draftRow(612)].map(row => row.id === 511 && saved
      ? { ...row, input_text: saved.inputText, draftRevision: 'fixture-511-updated' } : row);
    return { drafts: id ? rows.filter(row => row.id === id) : rows };
  }
  const review = /screening-sessions\/(11|12)\/review$/.exec(path);
  if (review && method === 'GET') {
    const own = review[1] === '12';
    const target = own ? 102 : 101;
    const source = enrollmentClinicalSource({ responses: { clients: [
      { clientId: 102, clinicalResponses: { presenting_problem: 'Only child B reported a synthetic concern.' } },
      { clinicalResponses: {} }
    ] } }, { targetClientId: target, clientIdsForSubmission: [101, 102] });
    return { clientCode: own ? 'SYN-B' : 'SYN-A', clientId: target,
      clientType: 'office', sourceHash: own ? 'hash-b' : 'hash-a',
      sourceReviewRequired: source.sourceReviewRequired, sourceNotice: source.sourceNotice,
      sourceText: source.mergedBag.presenting_problem || '',
      psc: { complete: own, answered: own ? 17 : 0, total: own ? 11 : null, subscales: {} },
      encounterProposal: { dateOfService: '2026-11-03', durationMinutes: 10, startTime: '10:00', endTime: '10:10', participants: 'Guardian', patientPresent: false },
      suggestedOutcome: 'further_evaluation', location: { code: '10' },
      proposedReview: { presentingProblem: source.mergedBag.presenting_problem || '', assessment: 'Synthetic reviewed assessment', followUp: 'Review in office.' } };
  }
  if (/screening-sessions\/(11|12)\/draft$/.test(path) && method === 'PUT') {
    return { review: { ...body, revision: (body.revision || 0) + 1 } };
  }
  if (path === '/api/medical-billing/screening-sessions/12/sign' && method === 'POST') {
    screenings.push(body);
    return { noteId: 99, signedAt: '2026-11-03T19:00:00Z' };
  }
  if (path.endsWith('/documents')) return [];
  if (path.endsWith('/versions')) return { originalRevisionId: 701, effectiveRevisionId: 701, revisions: [{ id: 701, revisionNumber: 1, status: 'approved' }] };
  if (path.endsWith('/document-reviews/note/71')) return { canCosign: true, contentHash: 'fixture-hash', reviewSnapshotToken: 'fixture-review',
    content: JSON.stringify({ note: { sections: { Narrative: 'Current synthetic signed narrative.' } } }) };
  if (path.endsWith('/medical-billing/notes/71')) return { note: { id: 71, agencyId: 7, reviewSnapshotToken: 'fixture-review',
    providerSignedAt: '2026-11-03T17:00:00Z', providerSignedByUserId: 71, clientName: 'Synthetic child',
    dateOfService: '2026-11-03', durationMinutes: 45, serviceCode: '90834', serviceLocationId: 5,
    locationLabel: 'Synthetic office', placeOfService: '11', startTime: '10:00', endTime: '10:45', structuredChart: { participants: 'Client only', patientPresent: true } } };
  if (path.endsWith('/cosign') && method === 'POST') {
    posts.push(body);
    return { cosignedAt: '2026-11-03T19:00:00Z' };
  }
  if (path.endsWith('/drafts/511') && method === 'PATCH') {
    if (saveFails) { conflictWrites++; return { httpStatus: 409, error: { code: 'CLINICAL_DRAFT_CONFLICT', message: 'Synthetic revision conflict' } }; }
    saved = body;
    return { id: 511, draftRevision: 'fixture-511-updated', draft: { id: 511, draftRevision: 'fixture-511-updated' } };
  }
  if (path.endsWith('/clients/note-aid/claim-unassigned') && method === 'POST') return { claimed: 0 };
  if (path.endsWith('/service-locations')) return { items: [{ id: 5, name: 'Synthetic office', is_active: 1, place_of_service: '11' }] };
  if (path.endsWith('/narriva/notes/71/status') && method === 'GET') return {review:quickReviewAvailable ?
    {id:902,phase:'output',status:'passed',quickSignEligible:true,scoring:{score:82,passed:true,threshold:70,criteria:[]},
      checks:['risk_safety','service_code','encounter_consent','necessity_interventions','participation_plan'].map(id=>({id,status:'passed',findings:[]}))} : null};
  if (path.endsWith('/clinical-notes/recovery/key') && method === 'POST' && body.agencyId === 7 &&
      body.scope?.userId === 71 && body.scope?.clientId === 22) {
    return {httpStatus:503, error:{message:'Recovery key service is outside this signing fixture.'}};
  }
  if (path.endsWith('/narriva/sessions/801/service')) return {session:{
    id:801, serviceCode:'H0004', locationLabel:'Booked synthetic school', placeOfService:'03'
  }};
  if (path.endsWith('/termination-workflow')) return { workflows: [] };
  if (path.endsWith('/agencies') || path.endsWith('/my-agencies')) return [{ id: 7, name: 'Synthetic practice' }];
  if (method !== 'GET') unexpectedWrites.push(method + ' ' + path);
  return {};
}
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: 'new',
    args: ['--disable-background-networking','--disable-sync','--no-first-run', ...(process.env.CI ? ['--no-sandbox'] : [])] });
  async function open(scenario) {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', async request => {
      const url = new URL(request.url());
      if (url.protocol === 'data:' || url.protocol === 'blob:') return request.continue();
      if (url.origin !== origin) { blocked.push(url.origin); return request.abort(); }
      if (!url.pathname.startsWith('/api/')) return request.continue();
      const data = fixture(url, request.method(), JSON.parse(request.postData() || '{}'));
      return request.respond({ status: data.httpStatus || 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto(origin + '/scripts/clinical-integrity/browser.html?scenario=' + scenario);
    await page.waitForSelector('body[data-ready="' + scenario + '"]');
    return page;
  }
  const a = await open('child-a');
  await a.waitForSelector('[data-testid="screening-source-review"]');
  assert.match(await a.$eval('h2', el => el.textContent), /SYN-A/);
  assert.equal(await a.$eval('.btn-primary', el => el.disabled), true);
  assert.doesNotMatch(await a.$eval('body', el => el.innerText), /Only child B/);
  await a.close();
  const b = await open('child-b');
  await b.waitForFunction(() => document.querySelector('h2')?.textContent.includes('SYN-B'));
  assert.equal(await b.$('[data-testid="screening-source-review"]'), null);
  assert.ok(await b.$$eval('textarea', els => els.some(el => el.value.includes('Only child B'))));
  for (const prefix of ['I confirmed the actual service', 'I confirmed the client', 'I reviewed the screening', 'The note is accurate', 'This screening service']) {
    const box = await b.evaluateHandle(prefix => Array.from(document.querySelectorAll('label'))
      .find(label => label.textContent.trim().startsWith(prefix))?.querySelector('input'), prefix);
    assert.ok(box.asElement(), prefix);
    await box.asElement().click();
    await box.dispose();
  }
  await b.waitForFunction(() => !document.querySelector('.btn-primary').disabled);
  const submitted = b.waitForResponse(response => response.url().endsWith('/screening-sessions/12/sign') && response.status() === 200);
  await b.click('.btn-primary');
  await submitted;
  assert.equal(screenings.length, 1);
  assert.equal(screenings[0].sourceHash, 'hash-b');
  assert.equal(screenings[0].presentingProblem, 'Only child B reported a synthetic concern.');
  await b.close();
  receipts.push('Two child-specific screening views, ambiguous source blocks signing, reviewed child submits its own source');
  const supervisor = await open('supervisor');
  await supervisor.waitForSelector('[data-testid="cosign"]');
  assert.equal(await supervisor.$eval('[data-testid="cosign"]', el => el.disabled), true);
  assert.ok((await supervisor.$eval('body', el => el.innerText)).includes('Current synthetic signed narrative.'));
  await supervisor.click('[data-testid="supervisor-attestation"]');
  await supervisor.click('[data-testid="cosign"]');
  await supervisor.waitForFunction(() => document.body.innerText.includes('Supervisor approved'));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].contentHash, 'fixture-hash');
  assert.equal(posts[0].reviewSnapshotToken, 'fixture-review');
  assert.equal(posts[0].reviewedAndApproved, true);
  await supervisor.close();
  receipts.push('Supervisor approval requires attestation and sends the reviewed snapshot');
  quickReviewAvailable = true;
  const quick = await open('supervisor');
  await quick.waitForSelector('[data-testid="quick-sign"]');
  assert.equal(await quick.$eval('[data-testid="quick-sign"]', el => el.disabled), true);
  await quick.click('[data-testid="supervisor-attestation"]');
  await quick.click('[data-testid="quick-sign"]');
  await quick.waitForFunction(() => document.body.innerText.includes('Supervisor approved'));
  assert.equal(posts.length, 2);
  assert.equal(posts[1].quickSign, true);
  assert.equal(posts[1].narrivaReviewId, 902);
  assert.equal(posts[1].reviewSnapshotToken, 'fixture-review');
  await quick.close();
  receipts.push('An eligible supervisor explicitly attests and sends the reviewed snapshot and review ID with Quick Sign.');
  const booked = await open('booked-location');
  const picker = '[data-note-field="location"] select[aria-label="Location"]';
  await booked.waitForFunction(selector => document.querySelector(selector)?.selectedOptions[0]?.textContent.includes('Booked synthetic school'), {}, picker);
  assert.ok(!(await booked.$eval('body', el => el.innerText)).includes('Select the service location in Encounter details before signing.'));
  await booked.select(picker, '');
  const locationIssue = '[data-testid="signing-issues"] li';
  await booked.waitForFunction(selector => [...document.querySelectorAll(selector)].some(el => el.textContent.includes('Select the service location')), {}, locationIssue);
  await booked.evaluate(selector => [...document.querySelectorAll(selector)].find(el => el.textContent.includes('Select the service location')).querySelector('button').click(), locationIssue);
  await booked.waitForFunction(selector => document.activeElement === document.querySelector(selector), {}, picker);
  await booked.select(picker, '__home__');
  await booked.waitForFunction(selector => ![...document.querySelectorAll(selector)].some(el => el.textContent.includes('Select the service location')), {}, locationIssue);
  await booked.close();
  receipts.push('The workspace opens with the booked school selected. Clearing it links directly to the location picker and correcting it clears the blocker.');
  const draft = await open('draft');
  const input = 'textarea[aria-label="Session Narrative"]';
  await draft.waitForSelector(input, { visible: true });
  await draft.click(input, { clickCount: 3 });
  await draft.keyboard.type(marker);
  await draft.click('#fixture-open-next');
  await draft.waitForSelector('[data-testid="workspace-navigation-status"] [type="button"]');
  assert.match(await draft.$eval(input, el => el.value), /edited before switching/);
  assert.match(await draft.$eval('[data-testid="workspace-navigation-status"]', el => el.innerText), /Keep editing/);
  assert.ok(conflictWrites > 0, 'Expected an actual rejected PATCH from the editor');
  const unload = new Promise(resolve => draft.once('dialog', async dialog => { await dialog.dismiss(); resolve(dialog.type()); }));
  await draft.evaluate(() => { setTimeout(() => location.reload(), 0); });
  assert.equal(await Promise.race([unload, new Promise((_, reject) => { const t = setTimeout(() => reject(Error('Browser did not warn before unloading dirty draft')), 5000); t.unref(); })]), 'beforeunload');
  receipts.push('Draft text survives a revision conflict and real browser reload cancellation');
  // Explicitly discard the retained text only after checking the conflict and reload guard.
  await draft.$$eval('[data-testid="workspace-navigation-status"] button', buttons => buttons.find(el => el.textContent.startsWith('Discard unsaved')).click());
  await draft.waitForFunction(selector => document.querySelector(selector)?.value === 'Stored draft 612', {}, input);
  await draft.close();
  receipts.push('Deliberate discard opens the selected draft and its own narrative');
  saveFails = false;
  const acknowledged = await open('draft');
  await acknowledged.waitForSelector(input, { visible: true });
  await acknowledged.click(input, { clickCount: 3 });
  await acknowledged.keyboard.type(marker);
  await acknowledged.click('#fixture-open-next');
  await acknowledged.waitForFunction(selector => document.querySelector(selector)?.value === 'Stored draft 612', {}, input);
  assert.equal(saved.inputText, marker);
  assert.equal(saved.expectedRevision, 'fixture-511');
  await acknowledged.close();
  receipts.push('Navigation saves the latest narrative against draft A before opening draft B');
  const covering=await open('covering');
  await covering.click('summary');
  assert.equal(await covering.$eval('button[type=submit]',el=>el.disabled),true);
  await covering.type('textarea','Synthetic encounter reviewed with its treating clinician.');
  for(const checkbox of await covering.$$('input[type=checkbox]'))await checkbox.click();
  await covering.click('button[type=submit]');
  await covering.waitForSelector('[role=status]');
  assert.equal(coveringPost.signingToken,'synthetic-note-hash');
  assert.deepEqual(coveringPost.coveringAttestation,{basis:'Synthetic encounter reviewed with its treating clinician.',reviewToken:'synthetic-cover-reference',responsibilityAccepted:true});
  assert.equal(coveringPost.agencyId,7);
  await covering.close();
  receipts.push('Covering clinician reviews the writer and renderer and submits a personally confirmed basis against the exact note.');
  assert.deepEqual(unexpectedWrites, []);
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ browser: await browser.version(), scope: 'production components with isolated synthetic HTTP responses', passed: receipts }));
} catch (error) {
  console.error('Completed browser scenarios', receipts, 'page errors', errors, 'unhandled fixture writes', unexpectedWrites, 'blocked origins', blocked);
  for (const page of (await browser?.pages()) || []) {
    const status = await page.evaluate(() => ({ status: document.querySelector('[data-testid="workspace-navigation-status"]')?.innerText,
      narrative: document.querySelector('textarea[aria-label="Session Narrative"]')?.value,
      alerts: Array.from(document.querySelectorAll('[role="alert"]'), n => n.innerText).filter(Boolean).slice(-4) })).catch(() => ({}));
    if (Object.keys(status).length) console.error('Synthetic editor state', JSON.stringify(status));
  }
  console.error('Fixture writes', JSON.stringify({ conflictWrites, saved }));
  throw error;
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
