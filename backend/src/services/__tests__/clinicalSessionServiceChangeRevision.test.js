import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: {} }));
vi.mock('../../models/Appointment.model.js', () => ({ default: {} }));
vi.mock('../narrivaAccess.service.js', () => ({
  requireNarrivaAgency: vi.fn(), requireNarrivaClient: vi.fn(),
  positiveId: value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null,
  narrivaError: (status, message, code) => Object.assign(new Error(message), { status, code }),
  parseNarrivaObject: value => {
    if (value && typeof value === 'object') return value;
    try { return JSON.parse(value || '{}'); } catch { return {}; }
  }
}));
vi.mock('../staffCareEligibility.service.js', () => ({ readStaffCareEligibility: vi.fn() }));
vi.mock('../agencySchedulingCatalog.service.js', () => ({ resolveAgencySchedulingCatalog: vi.fn() }));
vi.mock('../testingEligibility.service.js', () => ({ requireTestingEligibility: vi.fn() }));
vi.mock('../clinicalAfterHours.service.js', () => ({ reconcileClinicalAfterHours: vi.fn() }));
vi.mock('../clinicalNoteCrypto.service.js', () => ({ maybeEncryptNotePayload: value => value, maybeDecryptNotePayload: value => value }));
vi.mock('../chatEncryption.service.js', () => ({ decryptChatText: vi.fn() }));

import { changeClinicalSessionService } from '../clinicalSessionServiceChange.service.js';
import { clinicalDraftRevision } from '../../utils/clinicalDraftRevision.js';

const actor = { id: 7 };
const confirmation = {
  agencyId: 1, sessionId: 10, clientId: 20, expectedOldServiceCode: 'H0004',
  serviceCode: 'H2011', confirmed: true, justification: 'The confirmed service was crisis intervention.',
  durationMinutes: 60, modality: 'in_person'
};
const clone = value => structuredClone(value);
let state, deps, calls, failMainAcknowledgment, onMainCommit, mainCommits;

// Transactional synthetic storage exercises the actual service, journal and
// revision helpers without a live clinical database. Native MySQL coverage
// remains in clinicalSessionServiceChange.mysql.test.js.
function connection(plane) {
  let snapshot = null;
  const execute = vi.fn(async (sql, params = []) => {
    calls.push({ plane, sql, params: clone(params), transaction: !!snapshot });
    if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
    if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
    if (sql.startsWith('SELECT * FROM clinical_sessions')) return [[clone(state.clinical.session)]];
    if (sql.startsWith('SELECT * FROM clinical_notes')) return [clone(state.clinical.notes)];
    if (sql.startsWith('SELECT * FROM clinical_claims')) return [[]];
    if (sql.startsWith('SELECT * FROM agency_medical_service_codes')) return [[{
      is_active: 1, is_addon: 0, unit_calc_mode: 'MEDICAID_8_MINUTE_LADDER',
      unit_minutes: 15, min_minutes: 8, max_minutes: 247, max_units_per_session: 16
    }]];
    if (sql.startsWith('SELECT * FROM clinical_note_drafts WHERE id=')) {
      return [state.main.drafts.filter(row => Number(row.id) === Number(params[0])).map(clone)];
    }
    if (sql.startsWith('SELECT * FROM clinical_note_drafts WHERE agency_id=')) {
      return [state.main.drafts.filter(row => row.agency_id === params[0]
        && row.user_id === params[1] && row.clinical_session_id === params[2]).map(clone)];
    }
    if (sql.startsWith('UPDATE clinical_note_drafts SET service_code=')) {
      const row = state.main.drafts.find(draft => draft.id === params[2]);
      Object.assign(row, { service_code: params[0], output_json: params[1], updated_at: new Date('2026-11-06T18:00:01Z') });
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('UPDATE note_aid_work_queue_items')) return [{ affectedRows: 1 }];
    if (sql.startsWith('UPDATE clinical_sessions SET metadata_json=')) {
      state.clinical.session.metadata_json = JSON.parse(params[0]);
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('UPDATE clinical_sessions SET service_code=')) {
      Object.assign(state.clinical.session, { service_code: params[0], effective_service_code: params[1],
        billed_units: params[2], metadata_json: JSON.parse(params[3]) });
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unexpected synthetic query: ${sql}`);
  });
  return {
    execute,
    beginTransaction: vi.fn(async () => { snapshot = clone(state[plane]); }),
    commit: vi.fn(async () => {
      snapshot = null;
      if (plane === 'main') {
        mainCommits += 1;
        if (onMainCommit) onMainCommit(mainCommits);
        if (failMainAcknowledgment) {
          failMainAcknowledgment = false;
          throw new Error('Synthetic commit acknowledgment lost');
        }
      }
    }),
    rollback: vi.fn(async () => { if (snapshot) state[plane] = snapshot; snapshot = null; }),
    release: vi.fn()
  };
}

beforeEach(() => {
  calls = []; mainCommits = 0; failMainAcknowledgment = false; onMainCommit = null;
  state = {
    main: { drafts: [{ id: 60, agency_id: 1, user_id: 7, client_id: 20, clinical_session_id: 10,
      office_event_id: null, service_code: 'H0004', date_of_service: new Date('2026-11-06T00:00:00Z'),
      input_text: 'Saved authored input.', archived_at: null, updated_at: new Date('2026-11-06T18:00:00Z'),
      output_json: JSON.stringify({ sections: { Narrative: 'Preserve this authored content.' }, meta: { serviceCode: 'H0004' } }) }] },
    clinical: { session: { id: 10, agency_id: 1, client_id: 20, provider_user_id: 7,
      service_code: 'H0004', duration_minutes: 60, is_telehealth: 0, place_of_service: '11',
      encounter_status: 'completed', scheduled_start_at: '2026-11-06 15:00:00', scheduled_end_at: '2026-11-06 16:00:00',
      source_timezone: 'America/Denver', metadata_json: {} }, notes: [] }
  };
  const main = connection('main'), clinical = connection('clinical');
  deps = {
    mainDb: { getConnection: vi.fn(async () => main) },
    clinicalDb: { getConnection: vi.fn(async () => clinical), execute: clinical.execute },
    requireAgency: vi.fn(), requireClient: vi.fn(),
    readEligibility: vi.fn(async () => ({ canProvideCare: true, credentialTier: 'bachelors' })),
    resolveCatalog: vi.fn(async () => ({ eligibleServiceCodes: [{ code: 'H2011', minDurationMinutes: 8, maxDurationMinutes: 247 }] })),
    encrypt: value => value, decrypt: value => value,
    uuid: () => 'synthetic-service-operation', now: () => '2026-11-06T18:00:01Z'
  };
});

const draft = () => state.main.drafts[0];
const request = () => ({ ...confirmation, draftId: 60, expectedDraftRevision: clinicalDraftRevision(draft()) });
const updates = () => calls.filter(call => call.sql.startsWith('UPDATE '));

describe('service changes preserve the reviewed draft revision', () => {
  it('returns the exact locked result revision and preserves authored input and narrative', async () => {
    const input = request();
    const result = await changeClinicalSessionService(actor, input, deps);
    expect(result).toMatchObject({ changed: true, serviceCode: 'H2011', draftId: 60, draftRevision: clinicalDraftRevision(draft()) });
    expect(result.draftRevision).not.toBe(input.expectedDraftRevision);
    expect(draft().input_text).toBe('Saved authored input.');
    expect(JSON.parse(draft().output_json).sections.Narrative).toBe('Preserve this authored content.');
    const locks = calls.filter(call => call.sql.startsWith('SELECT * FROM clinical_note_drafts WHERE id='));
    expect(locks.length).toBeGreaterThanOrEqual(2);
    expect(locks.every(call => call.sql.endsWith('FOR UPDATE') && call.transaction)).toBe(true);
    expect(state.clinical.session.metadata_json.serviceCodeChanges[0].draftId).toBe(60);
  });

  it.each([undefined, null, ''])('requires a draft revision when a draft is supplied (%s)', async expectedDraftRevision => {
    await expect(changeClinicalSessionService(actor, { ...request(), expectedDraftRevision }, deps))
      .rejects.toMatchObject({ status: 428, code: 'CLINICAL_DRAFT_REVISION_REQUIRED' });
    expect(updates()).toEqual([]);
  });

  it('rejects another-window edits before changing any encounter or draft', async () => {
    const input = request();
    draft().input_text = 'A newer saved edit from another window.';
    await expect(changeClinicalSessionService(actor, input, deps)).rejects.toMatchObject({ status: 409, code: 'CLINICAL_DRAFT_CONFLICT' });
    expect(updates()).toEqual([]);
    expect(draft().input_text).toBe('A newer saved edit from another window.');
  });

  it.each(['agency_id', 'user_id', 'client_id', 'clinical_session_id'])('rejects a draft from a different %s scope', async field => {
    draft()[field] = 999;
    await expect(changeClinicalSessionService(actor, request(), deps)).rejects.toMatchObject({ status: 404 });
    expect(updates()).toEqual([]);
  });

  it('rejects an archived draft even if its current revision is supplied', async () => {
    draft().archived_at = new Date('2026-11-06T18:00:00Z');
    await expect(changeClinicalSessionService(actor, request(), deps)).rejects.toMatchObject({ status: 409, code: 'CLINICAL_DRAFT_NOT_EDITABLE' });
    expect(updates()).toEqual([]);
  });

  it.each([{ draftId: 'invalid' }, { draftId: -1 }, { draftId: undefined, expectedDraftRevision: 'unbound' }])('rejects malformed draft binding %j', async fields => {
    await expect(changeClinicalSessionService(actor, { ...confirmation, ...fields }, deps)).rejects.toMatchObject({ status: 400 });
    expect(updates()).toEqual([]);
  });

  it('retains the signed-note amendment guard with a valid draft revision', async () => {
    state.clinical.notes.push({ id: 80, created_by_user_id: 7, provider_signed_at: '2026-11-06 17:00:00' });
    await expect(changeClinicalSessionService(actor, request(), deps)).rejects.toMatchObject({ status: 409 });
    expect(updates()).toEqual([]);
  });

  it('preserves a no-draft scheduling caller without issuing a draft token', async () => {
    const result = await changeClinicalSessionService(actor, confirmation, deps);
    expect(result).toMatchObject({ changed: true, serviceCode: 'H2011' });
    expect(result).not.toHaveProperty('draftRevision');
    expect(result).not.toHaveProperty('draftId');
  });

  it('does not refresh a stale token on a completed-operation retry', async () => {
    const original = request();
    await changeClinicalSessionService(actor, original, deps);
    const writes = updates().length;
    await expect(changeClinicalSessionService(actor, original, deps)).rejects.toMatchObject({ status: 409, code: 'CLINICAL_DRAFT_CONFLICT' });
    expect(updates()).toHaveLength(writes);
    const reviewed = request();
    expect(await changeClinicalSessionService(actor, reviewed, deps)).toMatchObject({ changed: false, draftId: 60, draftRevision: reviewed.expectedDraftRevision });
  });

  it('requires reviewed reload after a lost main-commit acknowledgment, then safely resumes', async () => {
    const original = request();
    failMainAcknowledgment = true;
    await expect(changeClinicalSessionService(actor, original, deps)).rejects.toMatchObject({ status: 503, code: 'CLINICAL_SERVICE_CHANGE_PENDING' });
    expect(state.clinical.session.metadata_json.serviceCodeChangePending.draftId).toBe(60);
    const writes = updates().length;
    await expect(changeClinicalSessionService(actor, original, deps)).rejects.toMatchObject({ status: 409, code: 'CLINICAL_DRAFT_CONFLICT' });
    expect(updates()).toHaveLength(writes);
    expect(await changeClinicalSessionService(actor, request(), deps)).toMatchObject({ changed: true, draftId: 60, draftRevision: clinicalDraftRevision(draft()) });
    expect(state.clinical.session.metadata_json.serviceCodeChangePending).toBeUndefined();
  });

  it.each(['drop', 'swap'])('does not let a pending retry %s its bound draft', async mode => {
    failMainAcknowledgment = true;
    await expect(changeClinicalSessionService(actor, request(), deps)).rejects.toMatchObject({ code: 'CLINICAL_SERVICE_CHANGE_PENDING' });
    state.main.drafts.push({ ...clone(draft()), id: 61 });
    const retry = mode === 'drop' ? confirmation : { ...confirmation, draftId: 61, expectedDraftRevision: clinicalDraftRevision(state.main.drafts[1]) };
    const writes = updates().length;
    await expect(changeClinicalSessionService(actor, retry, deps)).rejects.toMatchObject({ status: 409, code: 'CLINICAL_DRAFT_CONFLICT' });
    expect(updates()).toHaveLength(writes);
  });

  it('does not return a newer unrelated token if the draft changes between the two commits', async () => {
    onMainCommit = count => { if (count === 1) draft().input_text = 'Concurrent authored content.'; };
    await expect(changeClinicalSessionService(actor, request(), deps)).rejects.toMatchObject({ status: 503, code: 'CLINICAL_SERVICE_CHANGE_PENDING' });
    expect(draft().input_text).toBe('Concurrent authored content.');
    expect(state.clinical.session.metadata_json.serviceCodeChangePending).toBeTruthy();
  });
});
