import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { isolatedWorkflowMysql, recoveryMysqlEnabled } from './fixtures/isolatedWorkflowMysql.js';
import MessageLog from '../../models/MessageLog.model.js';

const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({ default: {
  execute: (...args) => state.db.execute(...args)
} }));

describe.skipIf(!recoveryMysqlEnabled)('clinical SMS attempt recording on MySQL', () => {
  let fixture;
  beforeAll(async () => {
    fixture = await isolatedWorkflowMysql('clinical_sms_attempt');
    state.db = fixture.db;
    await state.db.query(`CREATE TABLE message_logs (id INT PRIMARY KEY AUTO_INCREMENT, agency_id INT, user_id INT,
      direction VARCHAR(10), delivery_status ENUM('pending','sent','received','failed'), metadata JSON, twilio_message_sid VARCHAR(64))`);
    const migration = await readFile(new URL('../../../../database/migrations/1642_notifyre_webhook_receipts.sql', import.meta.url), 'utf8');
    for (const statement of migration.replace(/^--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean)) {
      await state.db.query(statement);
    }
    vi.spyOn(MessageLog, 'syncParentContact').mockResolvedValue();
  });
  afterAll(async () => { vi.restoreAllMocks(); await fixture?.close(); });

  async function seed({direction = 'OUTBOUND', metadata = { legacyFlag: true, clinicalSmsAttempt: { version: 1, outcome: 'awaiting_provider' } }} = {}) {
    const [row] = await state.db.execute("INSERT INTO message_logs (agency_id,user_id,direction,delivery_status,metadata) VALUES(101,701,?,'unknown',?)", [direction, JSON.stringify(metadata)]);
    return row.insertId;
  }
  const record = (id, opts = {}) => MessageLog.recordClinicalSmsOutcome(id, { agencyId: 101, userId: 701, outcome: 'accepted', provider: 'notifyre', providerStatus: 'queued', sid: 'notifyre:fixture-'+id, ...opts });

  it('accepts identical concurrent confirmations, retains existing JSON and preserves a delivery callback on replay', async () => {
    const id = await seed();
    const results = await Promise.all([record(id), record(id)]);
    expect(results.every(row => row.id === id && row.metadata.legacyFlag && row.metadata.clinicalSmsAttempt.reason === null)).toBe(true);
    await Promise.all([record(id), state.db.execute("UPDATE message_logs SET delivery_status='delivered' WHERE id=? AND twilio_message_sid=?", [id, 'notifyre:fixture-'+id])]);
    expect((await record(id)).delivery_status).toBe('delivered');
  });
  it('allows one of two conflicting receipts and rejects later changes', async () => {
    const id = await seed();
    const receipts = ['A','B'].map(sid => record(id, {sid}));
    const outcomes = await Promise.allSettled(receipts);
    expect(outcomes.map(r => r.status).sort()).toEqual(['fulfilled','rejected']);
    await expect(record(id, {outcome:'uncertain', sid:null})).rejects.toThrow();
  });
  it('preserves JSON null, historical evidence, agency, author and direction boundaries', async () => {
    const id = await seed();
    await expect(record(id,{agencyId:102})).rejects.toThrow();
    await expect(record(id,{userId:702})).rejects.toThrow();
    for (const row of [await seed({direction:'INBOUND'}), await seed({metadata:{legacy:true}}), await seed({metadata:null})]) {
      await expect(record(row)).rejects.toThrow();
    }
    const caseSensitiveId = await seed();
    await state.db.execute("UPDATE message_logs SET twilio_message_sid='CaseSpecific' WHERE id=?", [caseSensitiveId]);
    await expect(record(caseSensitiveId, {sid:'casespecific'})).rejects.toThrow();
    const [[unchanged]] = await state.db.execute('SELECT metadata FROM message_logs WHERE id=?', [caseSensitiveId]);
    expect(unchanged.metadata.clinicalSmsAttempt.outcome).toBe('awaiting_provider');
    const uncertain = await record(id, {outcome:'uncertain', sid:'partial', providerStatus:null, reason:'partial_receipt'});
    expect(uncertain.twilio_message_sid).toBeNull();
    expect(uncertain.delivery_status).toBe('unknown');
    expect(uncertain.metadata.clinicalSmsAttempt.providerReceiptId).toBe('partial');
  });
});
