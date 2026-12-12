// Run against a disposable local MySQL socket. All employees, encounters and amounts are synthetic.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
process.env.SKIP_DB_CONNECT = '1';
const {
  payrollServiceReport,
  supplementalServiceReport,
  sourceStubLines,
  payrollSourceReview,
  saveSourceDecision,
  postWithSourceReview,
  sourceReceipts,
  appendNativeUnits,
  assertReviewed,
  serviceNoteStatus,
} = await import('../src/services/auricwellPayrollReview.service.js');
const {payrollPostServices}=await import('../src/services/payrollPostServices.service.js');
const {encryptFamilyBilling}=await import('../src/services/familyBillingEncryption.service.js');
process.env.FAMILY_BILLING_ENCRYPTION_KEY_BASE64=randomBytes(32).toString('base64');
const socketPath = process.env.BILLING_TEST_MYSQL_SOCKET;
assert(
  socketPath?.startsWith('/private/tmp/') || socketPath?.startsWith('/tmp/'),
  'Provide a disposable local fixture socket.',
);
const admin = await mysql.createConnection({ socketPath, user: 'root' });
const schema = 'aw_pay_test_' + randomUUID().replaceAll('-', '');
await admin.query('CREATE DATABASE ' + schema);
const db = mysql.createPool({
  socketPath,
  user: 'root',
  database: schema,
  timezone: '+00:00',
  multipleStatements: true,
});
db.on('connection', (connection) => connection.query('SET TIMESTAMP=1799366400'));
const deps = { db, clinical: db };
const main = { id: 50, agency_id: 2, period_start: '2026-11-21', period_end: '2026-12-04', status: 'staged' };
const next = { ...main, id: 51, period_start: '2026-12-05', period_end: '2026-12-18' };
const nlu = { ...main, id: 60, agency_id: 6 };
const read = (p) => payrollSourceReview(p, deps);
const save = (p, r, action, fields = {}) =>
  saveSourceDecision(
    p,
    {
      sessionId: r.sessionId,
      evidence: r.evidence,
      lastRevision: r.lastRevision,
      disposition: action,
      confirmDistinct: true,
      ...fields,
    },
    700,
    deps,
  );
async function runFixture(p, review) {
  assertReviewed(review);
  for (const [uid, hash] of sourceReceipts(review))
    await db.execute('REPLACE INTO payroll_summaries VALUES(?,?,?,?,?)', [
      p.id,
      p.agency_id,
      uid,
      20,
      JSON.stringify({ __auricwellReview: hash }),
    ]);
  await db.execute("UPDATE payroll_periods SET status='ran' WHERE id=?", [p.id]);
}
try {
  await db.query(`CREATE TABLE agencies(id INT PRIMARY KEY,slug VARCHAR(40));
    CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,initials VARCHAR(32),is_demo INT DEFAULT 0);
    CREATE TABLE clinical_claims(id INT PRIMARY KEY,clinical_session_id INT,agency_id INT,client_id INT,is_deleted INT);
    CREATE TABLE clinical_claim_sessions(agency_id INT,clinical_session_id INT,clinical_claim_id INT);
    CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(40),last_name VARCHAR(40));
    CREATE TABLE user_agencies(agency_id INT,user_id INT);
    CREATE TABLE payroll_periods(id INT PRIMARY KEY,agency_id INT,period_start DATE,period_end DATE,status VARCHAR(16),ran_at DATETIME,posted_at DATETIME,finalized_at DATETIME,ran_by_user_id INT,posted_by_user_id INT,finalized_by_user_id INT);
    CREATE TABLE payroll_imports(id INT PRIMARY KEY,agency_id INT,payroll_period_id INT,created_at DATETIME);
    CREATE TABLE payroll_period_runs(id INT PRIMARY KEY, payroll_import_id INT,payroll_period_id INT,agency_id INT,ran_at DATETIME);
    CREATE TABLE payroll_summaries(payroll_period_id INT,agency_id INT,user_id INT,finalized_units DECIMAL(10,2),breakdown JSON,PRIMARY KEY(payroll_period_id,user_id));
    CREATE TABLE payroll_import_rows(id INT PRIMARY KEY,agency_id INT,payroll_period_id INT,payroll_import_id INT,user_id INT,service_date DATE,service_code VARCHAR(32),unit_count INT,note_status VARCHAR(16),draft_payable INT,source_row_number INT);
    CREATE TABLE billing_client_profile_observations(agency_id INT,payroll_import_id INT,source_row_number INT,client_id INT,match_status VARCHAR(16));
    CREATE TABLE payroll_stage_carryovers(agency_id INT,payroll_period_id INT,user_id INT,service_code VARCHAR(32),carryover_finalized_units INT,computed_at DATETIME);
    CREATE TABLE payroll_manual_pay_lines(agency_id INT,payroll_period_id INT,user_id INT,amount DECIMAL(10,2),created_at DATETIME);
    CREATE TABLE payroll_staging_overrides(agency_id INT,payroll_period_id INT,user_id INT,service_code VARCHAR(32),finalized_units INT,updated_at DATETIME);
    CREATE TABLE clinical_sessions(id INT PRIMARY KEY,agency_id INT,client_id INT,appointment_id INT,office_event_id INT,billing_encounter_id INT,encounter_status VARCHAR(32),provider_user_id INT,scheduled_start_at DATETIME,source_timezone VARCHAR(40),effective_service_code VARCHAR(20),service_code VARCHAR(20),billed_units DECIMAL(10,2),metadata_json JSON);
    CREATE TABLE clinical_note_revision_heads(clinical_note_id INT,agency_id INT,effective_revision_id INT,pending_revision_id INT);
    CREATE TABLE clinical_note_revisions(id INT,agency_id INT,requires_supervisor_cosign INT,snapshot_json JSON);
    CREATE TABLE clinical_note_revision_approvals(agency_id INT,revision_id INT,approved_at DATETIME);
    CREATE TABLE clinical_notes(id INT PRIMARY KEY,agency_id INT,client_id INT,clinical_session_id INT,provider_signed_at DATETIME,supervisor_cosigned_at DATETIME,provider_signed_by_user_id INT,covering_rendered_by_user_id INT,created_by_user_id INT,note_type VARCHAR(32),metadata_json JSON,note_payload TEXT,is_billable TINYINT DEFAULT 1,is_deleted INT DEFAULT 0);
    CREATE TABLE clinical_note_drafts(id INT PRIMARY KEY,agency_id INT,user_id INT,client_id INT,clinical_session_id INT,office_event_id INT,service_code VARCHAR(32),date_of_service DATE,archived_at DATETIME,input_text TEXT,output_json TEXT);
    CREATE TABLE appointments(id INT,agency_id INT,status VARCHAR(32));
    CREATE TABLE clinical_work_archives(id INT,restored_at DATETIME,archived_at DATETIME);
    CREATE TABLE clinical_work_archive_resources(archive_id INT,resource_type VARCHAR(32),resource_id INT);`);
  await db.query(
    await readFile(
      new URL('../../database/migrations/1954_auricwell_payroll_session_reviews.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.query(
    await readFile(
      new URL('../../database/migrations/1963_auricwell_payroll_policy_receipts.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.query(`INSERT INTO agencies VALUES(2,'itsco'),(6,'nlu'),(8,'unrelated');
    INSERT INTO users VALUES(90,'Synthetic','Provider');
    INSERT INTO user_agencies VALUES(2,90),(6,90);
    INSERT INTO payroll_periods(id,agency_id,period_start,period_end,status) VALUES(50,2,'2026-11-21','2026-12-04','staged'),(51,2,'2026-12-05','2026-12-18','staged'),(60,6,'2026-11-21','2026-12-04','staged');
    INSERT INTO payroll_imports VALUES(30,2,50,NOW());
    INSERT INTO payroll_import_rows VALUES(303,2,50,30,90,'2026-12-02','90834',1,'FINALIZED',0,10);
    INSERT INTO billing_client_profile_observations(agency_id,payroll_import_id,source_row_number,client_id,match_status) VALUES(2,30,10,203,'matched');`);
  for (const [id, aid, date, status] of [
    [1, 2, '2026-11-30', 'scheduled'],
    [2, 2, '2026-12-01', 'completed'],
    [3, 2, '2026-12-02', 'completed'],
    [4, 2, '2026-12-03', 'scheduled'],
    [5, 2, '2026-11-29', 'completed'],
    [6, 2, '2026-12-03', 'no_show'],
    [7, 6, '2026-12-02', 'scheduled'],
    [8, 2, '2026-12-03', 'scheduled'],
    [9, 2, '2026-12-04', 'scheduled'],
  ]) {
    await db.execute(
      'INSERT INTO clinical_sessions(id,agency_id,client_id,encounter_status,provider_user_id,scheduled_start_at,source_timezone,service_code) VALUES(?,?,?,?,?,?,?,?)',
      [id, aid, 200 + id, status, 90, date + ' 18:00:00', 'America/Denver', '90834'],
    );
    if (id !== 8)
      await db.execute(
        'INSERT INTO clinical_note_drafts(id,agency_id,user_id,client_id,clinical_session_id,service_code,date_of_service,input_text) VALUES(?,?,?,?,?,?,?,?)',
        [100 + id, aid, 90, 200 + id, id, '90834', date, 'Synthetic saved draft'],
      );
  }
  await db.query(
    "INSERT INTO clinical_work_archives VALUES(1,NULL,NOW()); INSERT INTO clinical_work_archive_resources VALUES(1,'clinical_session',9); UPDATE clinical_note_drafts SET archived_at=NOW() WHERE id=109;",
  );
  for (const id of [2, 3, 5, 6])
    await db.execute(
      "INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id,provider_signed_at,provider_signed_by_user_id,note_type,metadata_json) VALUES(?,2,?,?,NOW(),90,'PROGRESS_NOTE',JSON_OBJECT('requiresSupervisorCosign',false))",
      [id, 200 + id, id],
    );
  await db.query(`ALTER TABLE payroll_import_rows ADD patient_first_name VARCHAR(120), ADD patient_first_name_ciphertext_b64 TEXT,
      ADD patient_first_name_iv_b64 VARCHAR(255),ADD patient_first_name_auth_tag_b64 VARCHAR(255);
    INSERT INTO clients(id,agency_id,initials) SELECT client_id,agency_id,IF(id=1,'QuZa',NULL) FROM clinical_sessions;
    INSERT INTO clinical_claims VALUES(70,1,2,201,0),(71,1,2,201,0),(72,8,2,208,0),(73,2,2,202,1);
    INSERT INTO clinical_claim_sessions VALUES(2,1,70)`);
  const insertImport =
    'INSERT INTO payroll_import_rows(id,agency_id,payroll_period_id,payroll_import_id,user_id,service_date,service_code,unit_count,note_status,draft_payable,source_row_number)';
  await db.query(
    insertImport +
      " VALUES(305,2,50,30,90,'2026-11-30','90837',1,'FINALIZED',0,15),(306,2,50,30,90,'2026-12-03','90837',1,'NO_NOTE',0,16)",
  );
  await db.query(
    "UPDATE payroll_import_rows SET patient_first_name='QuZa' WHERE id=305; UPDATE clinical_sessions SET service_code='90837' WHERE id=1",
  );
  const autoItem = () => read(main).then((v) => v.items.find((s) => s.sessionId === 1));
  const auto = await autoItem();
  assert.equal(auto.automaticMatch, true);
  assert.equal(auto.importRowId, 305);
  const staged = [{ userId: 90, serviceCode: '90837', finalizedUnits: 1 }];
  appendNativeUnits(staged, { items: [auto], periodId: 50 }, new Map());
  assert.equal(staged[0].finalizedUnits, 1);
  assert.equal(staged[0].auricwellPaidUnits, undefined);
  await assert.rejects(save(main, auto, 'pay', { units: 1 }), /skips this draft/);
  await db.query('ALTER TABLE clinical_claims ADD claim_number VARCHAR(60), ADD payer_name VARCHAR(60), ADD destination_payer_id VARCHAR(60), ADD payer_sequence INT, ADD claim_lifecycle VARCHAR(32)');
  await db.query(`ALTER TABLE clinical_sessions ADD claim_blocked_reason VARCHAR(150);
    ALTER TABLE billing_client_profile_observations ADD observed_fields_payload JSON, ADD row_fingerprint VARCHAR(64);
    CREATE TABLE family_receivables(id INT PRIMARY KEY,agency_id INT,client_id INT,source_key VARCHAR(100),status VARCHAR(16),amount_cents INT,source_type VARCHAR(32));
    CREATE TABLE family_receivable_allocations(receivable_id INT,amount_cents INT,paid_cents INT);
    CREATE TABLE client_billing_readiness(agency_id INT,client_id INT,coverage_mode VARCHAR(20));
    ALTER TABLE clients ADD primary_insurer_name VARCHAR(80);
    UPDATE clients SET primary_insurer_name='Self Pay' WHERE id=204;
    INSERT INTO client_billing_readiness VALUES(2,204,'unknown');
    CREATE TABLE client_billing_account_events(agency_id INT,client_id INT,id INT,action VARCHAR(40),created_at DATETIME);
    CREATE TABLE appointment_billing(appointment_id INT,responsible_client_id INT,settlement_mode VARCHAR(20),amount_cents INT,payment_status VARCHAR(20));
    INSERT INTO family_receivables VALUES(911,2,202,'2','open',6500,'clinical_self_pay');
    INSERT INTO family_receivable_allocations VALUES(911,6500,1000);
    UPDATE clinical_claims SET claim_number='SYN-A',payer_name='Synthetic Primary',payer_sequence=1 WHERE id=70;
    UPDATE clinical_claims SET claim_number='SYN-B',payer_name='Synthetic Secondary',payer_sequence=2 WHERE id=71`);
  await db.execute("UPDATE billing_client_profile_observations SET row_fingerprint='SYN',observed_fields_payload=? WHERE agency_id=2 AND source_row_number=10",
    [encryptFamilyBilling({fields:{primaryPayer:'Synthetic Report Payer',reportedClaimNumber:'TN-SYN',explicitMemberId:'NEVER-DISPLAY'}},'billing-client-profile-observation:2:30:10:SYN')]);
  const sourceReview=await read(main);
  await db.execute('INSERT INTO payroll_summaries VALUES(50,2,90,0,?)',[JSON.stringify({__auricwellReview:sourceReceipts(sourceReview).get(90),__auricwellSourceImportId:30})]);
  const preview=await payrollPostServices(main,90,true,deps);
  assert.equal(preview.pinned,true);assert.equal(preview.receiptMatches,true);
  const linked=preview.rows.filter(r=>r.sessionId===1);
  assert.equal(linked.length,1);assert.equal(linked[0].source,'TherapyNotes');
  assert.deepEqual(linked[0].claims.sort(),['Claim SYN-A · Synthetic Primary','Claim SYN-B · Synthetic Secondary (secondary)']);
  assert(preview.rows.find(r=>r.sessionId===2).claims.some(c=>c.includes('Self-pay balance #911 · open · $55.00 outstanding')));
  assert(preview.rows.find(r=>r.sessionId===4).claims.includes('Current self-pay setting · no posted service balance'));
  assert(preview.rows.find(r=>r.importRow===10).claims.includes('TherapyNotes claim TN-SYN'));
  assert(!JSON.stringify(preview).includes('NEVER-DISPLAY'));
  const limited=await payrollPostServices(main,90,false,deps);
  assert(limited.rows.every(r=>!r.claims.length));
  assert.deepEqual((await payrollPostServices(main,123,true,deps)).rows,[]);
  await db.execute('DELETE FROM payroll_summaries WHERE payroll_period_id=50');
  console.log('PASS provider preview: run import, matched service counted once, primary and secondary claims, self-pay balance, protected import payer and limited role');
  const report = await payrollServiceReport(main, deps);
  assert.equal(report.details.filter((s) => s.sessionId === 1 && s.hasClaim).length, 1);
  assert.equal(report.details.find((s) => s.sessionId === 8).noteStatus, 'No note');
  assert.equal(report.details.find((s) => s.sessionId === 2).hasClaim, false);
  assert.equal(report.billingRows.length, 3);
  assert.equal(report.billingRows.find((r) => r.rowId === 305).verifyExternalClaim, true);
  assert.equal(report.billingRows.find((r) => r.rowId === 306).payable, false);
  assert.deepEqual(report.billingRows.find((r) => r.rowId === 305).sessionIds, [1]);
  await db.query("INSERT INTO clients(id,agency_id,initials) VALUES(1001,2,'QuZa')");
  assert.equal((await autoItem()).automaticMatch, false);
  await db.query(
    "DELETE FROM clients WHERE id=1001; UPDATE clinical_sessions SET client_id=201,scheduled_start_at='2026-11-30 18:10:00',service_code='90837' WHERE id=4;UPDATE clinical_note_drafts SET client_id=201,date_of_service='2026-11-30' WHERE clinical_session_id=4",
  );
  assert.equal((await autoItem()).automaticMatch, false);
  await db.query(
    "UPDATE clinical_sessions SET client_id=204,scheduled_start_at='2026-12-03 18:00:00',service_code='90834' WHERE id=4;UPDATE clinical_note_drafts SET client_id=204,date_of_service='2026-12-03' WHERE clinical_session_id=4",
  );
  await db.query('UPDATE payroll_import_rows SET service_date=NULL WHERE id=305');
  const undated = await autoItem();
  assert.equal(undated.automaticMatch, false);
  await assert.rejects(save(main, undated, 'pay', { units: 1 }), /has no service date/);
  assert.equal(
    (await payrollServiceReport(main, deps)).billingRows.find((r) => r.rowId === 305).comparison,
    'Missing service date',
  );
  await db.query(
    "UPDATE payroll_import_rows SET note_status='NO_NOTE', service_date='2026-11-30' WHERE id=305",
  );
  assert.equal((await autoItem()).automaticMatch, false);
  await db.query("UPDATE payroll_import_rows SET note_status='FINALIZED' WHERE id=305");
  await runFixture({ ...main, id: 50 }, { enabled: true, items: [auto], exceptions: [] });
  await db.query(
    "UPDATE payroll_periods SET status='staged' WHERE id=50; DELETE FROM payroll_summaries WHERE payroll_period_id=50; DELETE FROM payroll_import_rows WHERE id IN(305,306); UPDATE clinical_sessions SET service_code='90834' WHERE id=1",
  );
  const { computeLineAmount } = await import('../src/services/paySystem.service.js');
  const example = computeLineAmount({
    rateProfile: { hcodeRate: 30, indirectRate: 18, autoIndirectMinutesPerHour: 10 },
    status: {},
    serviceCode: 'H0031',
    quantity: 120,
    rule: {
      category: 'direct',
      pay_divisor: 60,
      duration_minutes: 1,
      credit_value: 1 / 60,
      pay_system_bucket: 'hcode',
    },
  });
  assert.equal(example.amount, 60);
  assert.equal(example.autoIndirectHours * 60, 20);
  console.log(
    'PASS unique coded TherapyNotes 90837 skips the AuricWell draft; collisions, note needed and repeat visits stay separate; service report and hourly example',
  );
  assert.equal(serviceNoteStatus({ cosign_required: 1 }, true), 'Signed – cosign pending');
  assert.equal(serviceNoteStatus({}, true), 'Signed – cosign unverified');
  assert.equal(
    serviceNoteStatus({ cosign_required: 1, supervisor_cosigned_at: '2026-12-04' }, true),
    'Finalized',
  );
  // The reported pattern had seven same-day unpaid rows, four with a different code.
  for (let n = 0; n < 7; n++) {
    await db.execute(insertImport + ' VALUES(?,2,50,30,90,?,?,?,?,0,?)', [
      800 + n,
      '2026-12-01',
      n < 3 ? '90834' : '90832',
      1,
      'DRAFT',
      800 + n,
    ]);
  }
  const testedService = async () => (await read(main)).items.find((r) => r.sessionId === 2);
  const clean = await testedService();
  assert.deepEqual(
    [clean.candidates.length, clean.decision, clean.units, clean.policyDecision],
    [0, 'pay', 1, true],
  );
  const baseline = await supplementalServiceReport(main, deps);
  assert.equal(baseline.baselineImportId, 30);
  assert.equal(baseline.rows.find((r) => r.sessionId === 2).quantity, 1);
  assert.equal(baseline.rows.find((r) => r.sessionId === 3).outcome, 'Covered by billing import');
  assert.equal(baseline.rows.find((r) => r.sessionId === 8).quantity, null);
  // Rebuild the evidence shape persisted by the previous release for this synthetic review.
  const sourceKeys = [
    'sessionId',
    'clientId',
    'userId',
    'serviceDate',
    'serviceCode',
    'clinicalStatus',
    'archivedDraftOnly',
    'documentedUnits',
    'minuteBased',
    'documentedMinutes',
    'problems',
  ];
  const originalSource = Object.fromEntries(sourceKeys.map((key) => [key, clean[key]]));
  const originalRows = Array.from({ length: 7 }, (_, n) => ({
    id: 800 + n,
    periodId: 50,
    serviceDate: '2026-12-01',
    code: n < 3 ? '90834' : '90832',
    units: 1,
    payable: false,
    clientId: null,
    userId: 90,
    status: 'DRAFT',
    periodStatus: 'current',
    verifiedSummaryUnits: null,
  }));
  const legacyHash = createHash('sha256')
    .update(JSON.stringify([originalSource, 30, originalRows, [], [], null]))
    .digest('hex');
  await db.execute(
    "INSERT INTO payroll_session_reviews(agency_id,payroll_period_id,clinical_session_id,evidence_hash,disposition,payroll_units,actual_minutes,reviewed_by_user_id) VALUES(2,50,2,?,'pay',1,45,700)",
    [legacyHash],
  );
  assert.equal((await testedService()).actualMinutes, 45);
  assert.equal((await testedService()).policyDecision, false);
  await db.query('UPDATE payroll_import_rows SET draft_payable=1 WHERE id=800');
  const possible = await testedService();
  assert.equal(possible.needsAttention, true);
  assert.equal(possible.candidates.length, 1);
  assert.equal(possible.candidates[0].clientReference, 'Client unconfirmed');
  assert.equal(
    (await supplementalServiceReport(main, deps)).rows.find((r) => r.sessionId === 2).quantity,
    null,
  );
  assert.equal(possible.reviewId, null);
  originalRows[0].payable = true;
  const priorWithOverlap = createHash('sha256')
    .update(JSON.stringify([originalSource, 30, originalRows, [], [], null]))
    .digest('hex');
  await db.execute(
    'UPDATE payroll_session_reviews SET evidence_hash=? WHERE agency_id=2 AND clinical_session_id=2',
    [priorWithOverlap],
  );
  const retained = await testedService();
  assert.equal(retained.units, 1);
  assert.equal(retained.verifyPriorElection, true);
  assert.equal(retained.needsAttention, true);
  assert.throws(() => assertReviewed({ enabled: true, items: [retained], exceptions: [] }), /Complete/);
  assert.equal(
    (await supplementalServiceReport(main, deps)).rows.find((r) => r.sessionId === 2).quantity,
    null,
  );
  await save(main, retained, 'pay', { units: 1, actualMinutes: 45 });
  assert.equal((await testedService()).verifyPriorElection, false);
  assert.equal((await supplementalServiceReport(main, deps)).rows.find((r) => r.sessionId === 2).quantity, 1);

  await db.query(
    'DELETE FROM payroll_session_reviews WHERE agency_id=2 AND clinical_session_id=2; DELETE FROM payroll_import_rows WHERE id BETWEEN 800 AND 806',
  );
  console.log(
    'PASS seven unpaid rows excluded, unknown-client payable row held, exact import excluded from supplemental quantities',
  );
  const a = await read(main),
    b = await read(nlu);
  assert.deepEqual(
    a.items.map((s) => [s.sessionId, s.clinicalStatus]),
    [
      [1, 'Draft'],
      [2, 'Finalized'],
      [3, 'Finalized'],
      [4, 'Draft'],
    ],
  );
  assert.deepEqual(
    b.items.map((s) => s.sessionId),
    [7],
  );
  assert.equal(b.hasImport, false);
  assert.equal((await read({ ...main, agency_id: 8 })).enabled, false);
  assert.equal((await read({ ...main, period_end: '2026-11-29' })).enabled, false);
  console.log('PASS employer scope, inclusive cutover, signatures, archives, no-show and empty appointments');
  const find = (r, id) => r.items.find((s) => s.sessionId === id);
  await save(main, find(a, 1), 'pay', { units: 1, actualMinutes: 45 });
  await assert.rejects(save(main, find(a, 1), 'defer'), /changed/);
  await save(main, find(a, 2), 'pay', { units: 1 });
  await assert.rejects(save(main, find(a, 3), 'pay', { units: 1 }), /matches the same chart/);
  await save(main, find(a, 3), 'import', { importRowId: 303 });
  await save(main, find(a, 4), 'defer');
  const reviewed = await read(main);
  assertReviewed(reviewed);
  const rows = [{ userId: 90, serviceCode: '90834', finalizedUnits: 1 }],
    dated = new Map([['90:90834', [{ serviceDate: '2026-12-02', units: 1 }]]]);
  appendNativeUnits(rows, reviewed, dated);
  assert.equal(rows[0].finalizedUnits, 3);
  assert.equal(rows[0].auricwellPaidUnits, 2);
  assert.equal(rows[0].auricwellImportedUnits, 1);
  assert.equal(rows[0].auricwellDeferredCount, 1);
  assert.equal(dated.get('90:90834')[1].actualMinutes, 45);
  console.log(
    'PASS draft payable, draft deferred, signed payable, one matched import, dated units and stale edit',
  );
  await save(nlu, find(b, 7), 'pay', { units: 1 });
  await runFixture(nlu, await read(nlu));
  await assert.rejects(postWithSourceReview(nlu, 700, deps), /billing report/);
  await db.query(
    "INSERT INTO payroll_imports VALUES(31,6,60,NOW()); INSERT INTO payroll_import_rows(id,agency_id,payroll_period_id,payroll_import_id,user_id,service_date,service_code,unit_count,note_status,draft_payable,source_row_number) VALUES(304,6,60,31,90,'2026-12-02','90834',1,'FINALIZED',0,3);",
  );
  assert.equal(find(await read(nlu), 7).decision, null);
  await assert.rejects(postWithSourceReview(nlu, 700, deps), /Complete/);
  console.log('PASS missing Next Level Up import, later overlapping report invalidates prior decision');
  await db.query(
    "UPDATE clinical_sessions SET service_code='H0031',billed_units=1 WHERE id=7; UPDATE payroll_import_rows SET service_code='H0031',unit_count=30 WHERE id=304",
  );
  const timed = find(await read(nlu), 7);
  await assert.rejects(save(nlu, timed, 'pay', { units: 1 }), /actual work minutes/);
  await assert.rejects(save(nlu, timed, 'import', { importRowId: 304, actualMinutes: 43 }), /minutes differ/);
  await db.query('UPDATE payroll_import_rows SET unit_count=43 WHERE id=304');
  await save(nlu, find(await read(nlu), 7), 'import', { importRowId: 304, actualMinutes: 43 });
  assert.equal(find(await read(nlu), 7).units, 43);
  await db.query(
    "UPDATE clinical_sessions SET service_code='H0032' WHERE id=7; DELETE FROM payroll_import_rows WHERE id=304; INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id,provider_signed_at,provider_signed_by_user_id,note_type,metadata_json) VALUES(17,6,207,7,NOW(),90,'PROGRESS',JSON_OBJECT('durationMinutes',43))",
  );
  const timedSigned = find(await read(nlu), 7);
  assert.equal(timedSigned.documentedMinutes, 43);
  await assert.rejects(save(nlu, timedSigned, 'pay', { actualMinutes: 30 }), /documented/);
  await save(nlu, timedSigned, 'pay', { units: 1, actualMinutes: 43 });
  const minuteRows = [];
  appendNativeUnits(minuteRows, await read(nlu), new Map());
  assert.equal(minuteRows[0].finalizedUnits, 43);
  console.log('PASS H0031 import and signed H0032 use 43 real minutes; missing or conflicting minutes block');

  await runFixture(main, reviewed);
  await db.query('UPDATE payroll_summaries SET breakdown=JSON_OBJECT() WHERE payroll_period_id=50');
  await assert.rejects(postWithSourceReview(main, 700, deps), /changed/);
  await runFixture(main, await read(main));
  const outcomes = await Promise.all([
    postWithSourceReview(main, 700, deps),
    postWithSourceReview(main, 700, deps),
  ]);
  assert.equal(outcomes.filter((v) => v.affectedRows === 1).length, 1);
  const [[total]] = await db.query(
    'SELECT COUNT(*) n FROM payroll_session_allocations WHERE payroll_period_id=50',
  );
  assert.equal(total.n, 3);
  console.log('PASS stale summary and concurrent posting with exactly one allocation per service');
  assert.equal((await read(next)).items.length, 0);
  for (const id of [1, 4])
    await db.execute(
      "INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id,provider_signed_at,provider_signed_by_user_id,note_type,metadata_json) VALUES(?,2,?,?,NOW(),90,'PROGRESS_NOTE',JSON_OBJECT('requiresSupervisorCosign',false))",
      [id + 100, 200 + id, id],
    );
  assert.deepEqual(
    (await read(next)).items.map((s) => [s.sessionId, s.clinicalStatus]),
    [[4, 'Finalized']],
  );
  await db.query(
    "INSERT INTO payroll_imports VALUES(40,2,51,NOW()); INSERT INTO payroll_import_rows(id,agency_id,payroll_period_id,payroll_import_id,user_id,service_date,service_code,unit_count,note_status,draft_payable,source_row_number) VALUES(450,2,51,40,90,'2026-11-30','90834',1,'FINALIZED',0,1);",
  );
  const late = find(await read(next), 1);
  assert.equal(late.previouslyPaid, true);
  await assert.rejects(save(next, late, 'pay', { units: 1 }), /already allocated/);
  console.log(
    'PASS paid draft signed later earns no second allocation; held draft returns on signature; late import conflict',
  );
  const december30 = { ...nlu, id: 61, period_start: '2026-12-19', period_end: '2027-01-01' };
  await db.query(`INSERT INTO payroll_periods(id,agency_id,period_start,period_end,status) VALUES(61,6,'2026-12-19','2027-01-01','staged');
    INSERT INTO payroll_imports VALUES(61,6,61,NOW());
    INSERT INTO payroll_import_rows(id,agency_id,payroll_period_id,payroll_import_id,user_id,service_date,service_code,unit_count,note_status,draft_payable,source_row_number,patient_first_name)
      VALUES (610,6,61,61,90,'2026-12-30','90837',1,'FINALIZED',0,1,'QuZa');
    INSERT INTO clients(id,agency_id,initials) VALUES(216,6,'QuZa');
    INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,scheduled_start_at,source_timezone,service_code) VALUES(16,6,216,90,'2026-12-30 18:00:00','America/Denver','90837');
    INSERT INTO clinical_note_drafts(id,agency_id,client_id,user_id,clinical_session_id,service_code,date_of_service,input_text) VALUES(116,6,216,90,16,'90837','2026-12-30','Synthetic')`);
  const exampleMatch = await read(december30);
  assert.equal(exampleMatch.items.length, 1);
  assert.equal(exampleMatch.items[0].automaticMatch, true);
  await runFixture(december30, exampleMatch);
  await postWithSourceReview(december30, 700, deps);
  const [[receipt]] = await db.execute(
    'SELECT review_id,disposition,import_row_id,match_evidence,payroll_units FROM payroll_session_allocations WHERE agency_id=6 AND payroll_period_id=61',
  );
  assert.equal(receipt.review_id, null);
  assert.equal(receipt.import_row_id, 610);
  assert.equal(receipt.disposition, 'import');
  assert.equal(receipt.match_evidence.length, 64);
  assert.equal(Number(receipt.payroll_units), 1);
  const [[draft]] = await db.execute('SELECT archived_at,input_text FROM clinical_note_drafts WHERE id=116');
  assert.equal(draft.archived_at, null);
  assert.equal(draft.input_text, 'Synthetic');
  const policyPeriod = { ...main, id: 88, agency_id: 88 };
  await db.query(`INSERT INTO agencies VALUES(88,'next-level-up');
    INSERT INTO user_agencies VALUES(88,90);
    INSERT INTO payroll_periods(id,agency_id,period_start,period_end,status) VALUES(88,88,'2026-11-21','2026-12-04','staged');
    INSERT INTO payroll_imports VALUES(88,88,88,NOW());
    INSERT INTO payroll_period_runs VALUES(88,88,88,88,NOW());
    INSERT INTO clients(id,agency_id,initials) VALUES(880,88,'FiZa'),(881,88,'XX'),(882,88,'CA'),(883,88,'NO');
    INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,scheduled_start_at,source_timezone,service_code) VALUES
    (880,88,880,90,'2026-12-01 17:00:00','America/Denver','H0031'),(881,88,881,90,'2026-12-01 18:00:00','America/Denver','90834'),
    (882,88,882,90,'2026-12-02 17:00:00','America/Denver','90834'),(883,88,883,90,'2026-12-01 19:00:00','America/Denver','90837');
    INSERT INTO clinical_note_drafts(id,agency_id,user_id,client_id,clinical_session_id,service_code,date_of_service,input_text)
    VALUES(881,88,90,881,881,'90834','2026-12-01','Synthetic');
    INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id,provider_signed_at,provider_signed_by_user_id,note_type,metadata_json)
    VALUES(880,88,880,880,NOW(),90,'PROGRESS',JSON_OBJECT('requiresSupervisorCosign',false,'durationMinutes',43)),
      (882,88,882,882,NOW(),90,'PROGRESS',JSON_OBJECT('requiresSupervisorCosign',true));`);
  const pr = await read(policyPeriod);
  assert.deepEqual(
    pr.items.map((r) => [r.sessionId, r.decision, r.actualMinutes]),
    [
      [880, 'pay', 43],
      [881, 'defer', null],
      [882, 'defer', null],
    ],
  );
  const stub = sourceStubLines([...pr.items, ...pr.noNoteServices], 88, {
    H0031: { finalizedUnits: 43, amount: 43 },
  });
  assert.equal(stub.filter((r) => r.unpaid).length, 3);
  assert.equal(stub.find((r) => r.clinicalStatus === 'No note').units, 0);
  assert.equal(stub.find((r) => r.clinicalStatus === 'Signed – cosign pending').unpaid, true);
  const beforePost = await supplementalServiceReport(policyPeriod, deps);
  assert.deepEqual(
    beforePost.rows.filter((r) => r.quantity).map((r) => [r.quantity, r.measure]),
    [[43, 'minutes']],
  );
  await runFixture(policyPeriod, pr);
  await postWithSourceReview(policyPeriod, 700, deps);
  const [policyReceipts] = await db.query(
    'SELECT decision_origin,reviewed_by_user_id FROM payroll_session_reviews WHERE agency_id=88',
  );
  assert.equal(policyReceipts.length, 3);
  assert(policyReceipts.every((r) => r.decision_origin === 'policy' && r.reviewed_by_user_id === null));
  await db.query('INSERT INTO payroll_imports VALUES(89,88,88,NOW()+INTERVAL 1 DAY)');
  const [[closed]] = await db.query('SELECT * FROM payroll_periods WHERE id=88');
  const afterPost = await supplementalServiceReport(closed, deps);
  assert.equal(afterPost.baselineImportId, 88);
  assert.equal(afterPost.rows.find((r) => r.sessionId === 880).outcome, 'Already allocated in payroll');
  assert.equal(afterPost.rows.filter((r) => r.quantity).length, 0);
  console.log(
    'PASS policy receipts, 43-minute supplemental preview, no note and cosign on stub, pinned posted import and no repeated quantity',
  );
  const encounterPeriod = { ...main, id: 91, agency_id: 91 };
  const followingPeriod = { ...next, id: 92, agency_id: 91 };
  await db.query(`INSERT INTO agencies VALUES(91,'itsco');
    INSERT INTO user_agencies VALUES(91,90);
    INSERT INTO payroll_periods(id,agency_id,period_start,period_end,status) VALUES
      (91,91,'2026-11-21','2026-12-04','staged'),(92,91,'2026-12-05','2026-12-18','staged');
    INSERT INTO payroll_imports VALUES(91,91,91,NOW()),(92,91,92,NOW());
    INSERT INTO clients(id,agency_id,initials) VALUES(910,91,'TeQa');
    INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,scheduled_start_at,source_timezone,service_code)
      VALUES(910,91,910,90,'2026-12-03 17:00:00','America/Denver','90834');
    INSERT INTO payroll_stage_carryovers VALUES(91,91,90,'90834',8,NOW());
    INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id,provider_signed_at,provider_signed_by_user_id,note_type,metadata_json)
      VALUES(910,91,910,910,NOW(),90,'PROGRESS_NOTE',JSON_OBJECT('requiresSupervisorCosign',false,'dateOfService','2026-12-03','serviceCode','90834')),
            (911,91,910,910,NOW(),90,'PROGRESS_NOTE',JSON_OBJECT('requiresSupervisorCosign',false,'dateOfService','2026-12-03','serviceCode','90834'))`);
  const encounter = async p => (await read(p)).items.find(r => r.sessionId === 910);
  await db.query('UPDATE clinical_notes SET is_billable=0 WHERE id=910');
  const nonbillable = await encounter(encounterPeriod);
  assert.equal(nonbillable.noteReview.canVerifyOneVisit, false);
  await assert.rejects(save(encounterPeriod, nonbillable, 'pay', { units: 1, confirmOneVisit: true }), /Hold the service/);
  await db.query('UPDATE clinical_notes SET is_billable=1 WHERE id=910');
  const flagged = await encounter(encounterPeriod);
  assert.equal(flagged.needsAttention, true);
  assert.equal(flagged.decision, null);
  assert.equal(flagged.canHoldForReview, true);
  assert.equal(flagged.noteReview.canVerifyOneVisit, true);
  assert.equal(Number(flagged.otherPay[0].quantity), 8);
  await assert.rejects(save(encounterPeriod, flagged, 'pay', { units: 1 }), /all listed notes/);
  await assert.rejects(save(encounterPeriod, flagged, 'pay', { units: 2, confirmOneVisit: true }), /one payroll unit/);
  await save(encounterPeriod, flagged, 'pay', { units: 1, confirmOneVisit: true });
  const verified = await encounter(encounterPeriod);
  assert.equal(verified.units, 1);
  assert.equal(verified.needsAttention, false);
  assert.deepEqual(verified.serviceContext.verifiedNoteIds, [910,911]);

  // Only the other note qualifies the session by date, but this sibling must still prevent paying it.
  await db.query("UPDATE clinical_sessions SET scheduled_start_at='2026-11-25 17:00:00' WHERE id=910");
  await db.query("UPDATE clinical_notes SET metadata_json=JSON_SET(metadata_json,'$.serviceCode','90837','$.dateOfService','2026-12-05') WHERE id=910");
  await assert.rejects(save(encounterPeriod, verified, 'pay', { units: 1, confirmOneVisit: true }), /changed/);
  const conflict = await encounter(encounterPeriod);
  assert.equal(conflict.noteReview.canVerifyOneVisit, false);
  assert.equal(conflict.needsAttention, true);
  await assert.rejects(save(encounterPeriod, conflict, 'pay', { units: 1, confirmOneVisit: true }), /Hold the service/);
  await assert.rejects(save(encounterPeriod, conflict, 'defer', { confirmDistinct: false }), /held unpaid/);
  await db.query(insertImport + " VALUES(910,91,91,91,90,'2026-12-03','90834',1,'FINALIZED',0,910)");
  await db.query("INSERT INTO billing_client_profile_observations(agency_id,payroll_import_id,source_row_number,client_id,match_status) VALUES(91,91,910,910,'matched')");
  const duplicate = await encounter(encounterPeriod);
  assert.equal(duplicate.needsBillingLink,true);
  await assert.rejects(save(encounterPeriod, duplicate, 'defer'), /Link the matching session/);
  await db.query('DELETE FROM payroll_import_rows WHERE id=910');
  await save(encounterPeriod, conflict, 'defer');
  const held = await read(encounterPeriod);
  assert.equal(held.items[0].needsAttention, false);
  assert.equal(held.items[0].serviceContext.payrollHoldReason, 'service_review');
  assert.equal(sourceStubLines(held.items,91,{})[0].units, 0);
  assert.equal((await supplementalServiceReport(encounterPeriod,deps)).rows[0].outcome,'Held unpaid');
  await runFixture(encounterPeriod, held);
  await postWithSourceReview(encounterPeriod,700,deps);
  const allocationCount = async () => Number((await db.query('SELECT COUNT(*) AS n FROM payroll_session_allocations WHERE agency_id=91 AND clinical_session_id=910'))[0][0].n);
  assert.equal(await allocationCount(),0);
  // Once the source is resolved, the earlier financial hold still requires manual review.
  await db.query("UPDATE clinical_notes SET is_deleted=1 WHERE id=910");
  const carried = await encounter(followingPeriod);
  assert.equal(carried.heldForReviewSincePeriod,91);
  assert.equal(carried.decision,null);
  assert.equal(carried.needsAttention,true);
  await save(followingPeriod,carried,'pay',{units:1});
  await runFixture(followingPeriod,await read(followingPeriod));
  await postWithSourceReview(followingPeriod,700,deps);
  assert.equal(await allocationCount(),1);
  console.log('PASS finalized multi-note encounter, eight-unit carryover, explicit one-visit review, stale/conflicting evidence, unpaid hold through posting and later single allocation');
  await db.query('DROP TABLE clinical_claim_sessions');
  const primaryOnly = await payrollServiceReport(main, deps);
  assert.equal(primaryOnly.groupLinksAvailable, false);
  assert.equal(primaryOnly.details.find((r) => r.sessionId === 2).hasClaim, null);
  assert.equal(primaryOnly.details.find((r) => r.sessionId === 1).hasClaim, true);
  console.log(
    'PASS December 30 finalized TherapyNotes + AuricWell draft: one source on posting, preserved draft and automatic receipt',
  );
} finally {
  await db.end();
  await admin.query('DROP DATABASE ' + schema);
  await admin.end();
  const { default: mainPool } = await import('../src/config/database.js');
  const { default: clinicalPool } = await import('../src/config/clinicalDatabase.js');
  await Promise.all([mainPool.end(), clinicalPool.end()]);
}
