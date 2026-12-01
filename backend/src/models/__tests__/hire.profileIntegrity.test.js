import { DatabaseSync } from 'node:sqlite';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const adapter = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: adapter }));
import HiringProfile from '../HiringProfile.model.js';

// Execute the real model against a relational store. Only MySQL's upsert syntax
// is translated; omitted-field behavior, unique-key updates and stored records
// are exercised, rather than asserted from a mock returning the expected result.
let db;
const columns = ['candidate_user_id INTEGER UNIQUE', 'stage TEXT', 'applied_role TEXT', 'source TEXT',
  'job_description_id INTEGER', 'cover_letter_text TEXT', 'references_json TEXT', 'references_consent_json TEXT',
  'references_consent_at TEXT', 'job_acknowledged INTEGER', 'fluent_languages_json TEXT', 'credential TEXT',
  'license_number TEXT', 'best_time_to_contact TEXT', 'interview_availability TEXT', 'independently_credentialed INTEGER',
  'group_practice_insurances TEXT', 'willing_to_supervise INTEGER'];
function schema(size = 'full') {
  db?.close(); db = new DatabaseSync(':memory:');
  const selected = size === 'minimal' ? columns.slice(0, 4) : size === 'legacy' ? columns.slice(0, 11).filter(c => !c.startsWith('references_consent_')) : size === 'consent' ? columns.slice(0, 11) : columns;
  db.exec(`CREATE TABLE hiring_profiles (id INTEGER PRIMARY KEY, ${selected.join(', ')}, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE hiring_reference_requests (id INTEGER PRIMARY KEY, hiring_profile_id INTEGER, agency_id INTEGER, status TEXT, responses_json TEXT);`);
  adapter.execute.mockImplementation(async (sql, params) => {
    try {
      const translated = sql.replace(/ON DUPLICATE KEY UPDATE/g, 'ON CONFLICT(candidate_user_id) DO UPDATE SET')
        .replace(/VALUES\((\w+)\)/g, (_, column) => `excluded.${column}`);
      const statement = db.prepare(translated);
      return /^\s*SELECT/.test(sql) ? [statement.all(...params)] : [statement.run(...params)];
    } catch (error) {
      if (/no column named/.test(error.message)) error.code = 'ER_BAD_FIELD_ERROR';
      throw error;
    }
  });
}
const application = {candidateUserId: 51, stage: 'interview', appliedRole: 'QA Analyst', source: 'Public application', jobDescriptionId: 17,
  coverLetterText: 'Synthetic cover letter', referencesJson: [{name: 'QA Referee', email: 'ref@example.test'}],
  referencesConsentJson: {digitalFormAtInterviewOrOffer: true, referenceReleaseSigned: true}, referencesConsentAt: '2026-12-01 10:00:00',
  jobAcknowledged: true, fluentLanguagesJson: ['English', 'Spanish'], credential: 'Synthetic degree', licenseNumber: 'QA-NOT-A-LICENSE',
  bestTimeToContact: 'Morning', interviewAvailability: 'Tuesday', independentlyCredentialed: false, groupPracticeInsurances: 'QA only', willingToSupervise: false};
beforeEach(() => { vi.clearAllMocks(); schema(); });
afterEach(() => { db.close(); db = null; });

describe('hiring profile patch integrity', () => {
  it.each(['interview', 'offer', 'hired', 'not_hired', 'applied'])('preserves the entire application and completed reference during a %s transition', async stage => {
    const before = await HiringProfile.upsert(application);
    const savedAnswer = JSON.stringify({strengths: 'Synthetic response', questionnaireVersion: 3});
    db.prepare('INSERT INTO hiring_reference_requests VALUES (?, ?, ?, ?, ?)').run(91, before.id, 4, 'completed', savedAnswer);
    const after = await HiringProfile.upsert({candidateUserId: 51, stage});
    expect({...after, stage: before.stage}).toEqual(before);
    expect(db.prepare('SELECT * FROM hiring_reference_requests').get()).toMatchObject({hiring_profile_id: before.id, status: 'completed', responses_json: savedAnswer});
  });
  it('preserves later reference/consent edits when an unrelated stage is saved', async () => {
    await HiringProfile.upsert(application);
    await HiringProfile.upsert({candidateUserId: 51, referencesJson: [{name: 'New QA reference'}], referencesConsentJson: {revoked: true}});
    const result = await HiringProfile.upsert({candidateUserId: 51, stage: 'hired'});
    expect(JSON.parse(result.references_json)).toEqual([{name: 'New QA reference'}]);
    expect(JSON.parse(result.references_consent_json)).toEqual({revoked: true});
  });
  it('preserves omitted and undefined fields but accepts explicit edits and clears', async () => {
    await HiringProfile.upsert(application);
    const result = await HiringProfile.upsert({candidateUserId: 51, stage: undefined, referencesJson: undefined, referencesConsentJson: null, coverLetterText: null, jobAcknowledged: false, fluentLanguagesJson: [], willingToSupervise: true});
    expect(result.stage).toBe('interview'); expect(JSON.parse(result.references_json)).toEqual(application.referencesJson);
    expect(result.references_consent_json).toBeNull(); expect(result.cover_letter_text).toBeNull();
    expect(result.job_acknowledged).toBe(0); expect(result.fluent_languages_json).toBe('[]'); expect(result.willing_to_supervise).toBe(1);
    expect((await HiringProfile.upsert({candidateUserId: 51, referencesJson: []})).references_json).toBe('[]');
  });
  it('uses creation defaults only for new candidates and makes an empty existing patch harmless', async () => {
    const created = await HiringProfile.upsert({candidateUserId: 62});
    expect(created).toMatchObject({stage: 'applied', job_acknowledged: 0, references_json: null});
    expect(await HiringProfile.upsert({candidateUserId: 62})).toEqual(created);
  });
  it.each(['consent', 'legacy', 'minimal'])('preserves all available fields on the supported %s schema', async size => {
    schema(size);
    const before = await HiringProfile.upsert(application);
    const after = await HiringProfile.upsert({candidateUserId: 51, stage: 'hired'});
    expect({...after, stage: before.stage}).toEqual(before);
  });
  it('does not hide a database outage behind a reduced-schema retry', async () => {
    adapter.execute.mockRejectedValueOnce(new Error('Database unavailable'));
    await expect(HiringProfile.upsert({candidateUserId: 51, stage: 'hired'})).rejects.toThrow('Database unavailable');
    expect(adapter.execute).toHaveBeenCalledOnce();
  });
});
