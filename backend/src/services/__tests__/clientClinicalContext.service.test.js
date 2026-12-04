import { expect, it, vi } from 'vitest';

vi.mock('../../config/clinicalDatabase.js', () => ({ default: {} }));
vi.mock('../clinicalDiagnosisAttach.service.js', () => ({ upsertClinicalDiagnosis: vi.fn(async () => 9) }));
vi.mock('../clinicalNoteCrypto.service.js', () => ({
  maybeEncryptNotePayload: vi.fn(() => 'encrypted-medication-list'),
  maybeDecryptNotePayload: vi.fn(() => '{"items":[],"commentsHtml":""}')
}));

import { normalizeChartMedications, saveClientClinicalContext } from '../clientClinicalContext.service.js';
import { maybeEncryptNotePayload } from '../clinicalNoteCrypto.service.js';
import { upsertClinicalDiagnosis } from '../clinicalDiagnosisAttach.service.js';

const scope = { agencyId: 8, clientId: 24, actorUserId: 2 };
function fixture({ revision = 4, diagnoses = [] } = {}) {
  const db = {
    beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(),
    execute: vi.fn(async sql => {
      if (sql.startsWith('SELECT revision')) return [[{ revision }]];
      if (sql.startsWith('SELECT * FROM clinical_client_context')) {
        return [[{ revision: revision + 1, presenting_problem: 'Existing concern', medications_json: 'encrypted-medication-list' }]];
      }
      if (sql.startsWith('SELECT')) return [diagnoses];
      return [{}];
    })
  };
  return { db, database: { getConnection: async () => db } };
}

it('validates names in structured medication records and retains route and prescriber', () => {
  expect(() => normalizeChartMedications({ items: [{ dose: '10 mg' }] })).toThrow('Enter a name');
  expect(normalizeChartMedications({ items: [{ name: ' Example ', dose: '10 mg', route: 'oral', prescriber: 'Example prescriber' }] }))
    .toEqual({ items: [{ name: 'Example', dose: '10 mg', frequency: '', route: 'oral', prescriber: 'Example prescriber' }], commentsHtml: '' });
});

it('stores an explicitly empty encrypted medication list without overwriting the presenting problem or diagnoses', async () => {
  const { db, database } = fixture();
  const result = await saveClientClinicalContext({ ...scope, input: { revision: 4, medications: { items: [] } } }, database);
  expect(maybeEncryptNotePayload).toHaveBeenCalledWith('{"items":[],"commentsHtml":""}');
  expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('SET medications_json='), ['encrypted-medication-list', 8, 24]);
  expect(db.execute.mock.calls.some(([sql]) => /UPDATE clinical_diagnoses|presenting_problem=VALUES/.test(sql))).toBe(false);
  expect(result).toMatchObject({ revision: 5, presentingProblem: 'Existing concern', medications: { items: [] } });
  expect(db.commit).toHaveBeenCalledOnce();
});

it('rejects a stale chart revision before writing any changes', async () => {
  const { db, database } = fixture({ revision: 5 });
  await expect(saveClientClinicalContext({ ...scope, input: { revision: 4, medications: { items: [] } } }, database))
    .rejects.toMatchObject({ status: 409 });
  expect(db.execute.mock.calls).toHaveLength(2);
  expect(db.rollback).toHaveBeenCalledOnce();
  expect(db.commit).not.toHaveBeenCalled();
});

it('preserves the old diagnosis justification before updating the active diagnosis', async () => {
  const { db, database } = fixture({ diagnoses: [
    { id: 9, icd10_code: 'F41.9', description: 'Example', justification: 'Original clinical justification', is_primary: 1, clinical_note_id: 34 }
  ] });
  await saveClientClinicalContext({
    ...scope, input: { revision: 4, diagnoses: [{ icd10Code: 'F41.9', description: 'Example', justification: 'Revised justification', isPrimary: true }] }
  }, database);
  const copy = db.execute.mock.calls.findIndex(([sql]) => sql.includes('INSERT INTO clinical_diagnoses'));
  expect(copy).toBeGreaterThan(-1);
  expect(db.execute.mock.calls[copy][0]).toContain('is_primary,0');
  expect(db.execute.mock.calls[copy][1]).toEqual([8, 24, 9]);
  expect(db.execute.mock.invocationCallOrder[copy]).toBeLessThan(upsertClinicalDiagnosis.mock.invocationCallOrder[0]);
  expect(upsertClinicalDiagnosis).toHaveBeenCalledWith(expect.objectContaining({ justification: 'Revised justification' }), expect.any(Object));
  expect(db.commit).toHaveBeenCalledOnce();
});
