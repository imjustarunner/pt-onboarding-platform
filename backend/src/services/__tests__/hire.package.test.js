import { describe, it, expect, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), getConnection: vi.fn(),
  pkg: vi.fn(), modules: vi.fn(), docs: vi.fn(), links: vi.fn(), focuses: vi.fn(), track: vi.fn(), trackModules: vi.fn(), checklist: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: m }));
// These package transaction fixtures select no company guides. Keep their
// synthetic catalog independent of private runtime-restored library assets.
vi.mock('../documentTrainingContent.js', () => ({ trainingDefinitionsFor: () => [] }));
vi.mock('../../models/OnboardingPackage.model.js', () => ({ default: { findById: m.pkg, getModules: m.modules,
  getDocuments: m.docs, getIntakeLinks: m.links, getTrainingFocuses: m.focuses, getChecklistItems: m.checklist } }));
vi.mock('../../models/Module.model.js', () => ({ default: { findById: async (id) => ({ id, title: 'Profile' }) } }));
vi.mock('../../models/DocumentTemplate.model.js', () => ({ default: { findById: async (id) => ({ id, name: 'Tax form' }) } }));
vi.mock('../../models/CustomChecklistItem.model.js', () => ({ default: { findByModule: async () => [], findByTrainingFocus: async () => [] } }));
vi.mock('../../models/TrainingTrack.model.js', () => ({ default: { findById: m.track, getModules: m.trackModules } }));
import { assignPackageToUser } from '../packageAssignment.service.js';
const db = { execute: m.execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
const request = { packageId: 10, userId: 2, agencyId: 1, assignedByUserId: 3 };
beforeEach(() => {
  vi.clearAllMocks(); m.getConnection.mockResolvedValue(db);
  m.track.mockResolvedValue({ id: 22, name: 'Orientation', agency_id: 1, is_active: 1 }); m.trackModules.mockResolvedValue([{ id: 33 }]);
  m.pkg.mockResolvedValue({ agency_id: 1, is_active: 1, package_type: 'onboarding', name: 'New hire' });
  m.modules.mockResolvedValue([{ module_id: 11 }]); m.docs.mockResolvedValue([{ document_template_id: 12 }]);
  m.links.mockResolvedValue([{ intake_link_id: 13, public_key: 'public-key', title: 'Questionnaire' }]);
  m.focuses.mockResolvedValue([]); m.checklist.mockResolvedValue([]);
  m.execute.mockImplementation(async (sql) => sql.startsWith('SELECT id FROM users') || sql.startsWith('SELECT user_id') ? [[{ id: 2 }]] : [[]]);
});
describe('package assignment', () => {
  it('assigns forms, training and documents with required onboarding provenance', async () => {
    await assignPackageToUser(request);
    const inserts = m.execute.mock.calls.filter(([sql]) => sql.includes('INSERT INTO tasks'));
    expect(inserts.map(([, params]) => params[0])).toEqual(['training', 'document', 'intake_form']);
    for (const [sql, params] of inserts) {
      expect(sql).toContain("'pending', 1"); expect(JSON.parse(params[8])).toMatchObject({ fromPackage: 10, portalPhase: 'onboarding' });
    }
    expect(db.commit).toHaveBeenCalledTimes(1);
  });
  it('does not duplicate tasks when assignment is retried', async () => {
    m.execute.mockImplementation(async (sql) => {
      if (sql.includes('SELECT id, task_type')) return [[{ task_type: 'training', reference_id: 11 }, { task_type: 'document', reference_id: 12 }, { task_type: 'intake_form', reference_id: 13 }]];
      if (sql.startsWith('SELECT id FROM users') || sql.startsWith('SELECT user_id')) return [[{ id: 2 }]];
      return [[]];
    });
    await assignPackageToUser(request);
    expect(m.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO tasks'))).toBe(false);
  });
  it('freezes assigned document source and field definitions for later signing', async () => {
    m.execute.mockImplementation(async (sql) => {
      if (sql.includes('INSERT INTO tasks')) return [{ insertId: 99 }];
      if (sql.startsWith('SELECT id FROM users') || sql.startsWith('SELECT user_id')) return [[{ id: 2 }]];
      return [[]];
    });
    await assignPackageToUser(request);
    const snapshot = m.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO user_specific_documents'));
    expect(snapshot[1].slice(0, 3)).toEqual([2, 99, 'Tax form']);
    expect(snapshot[0]).toContain('field_definitions'); expect(snapshot[0]).toContain('signature_page');
  });
  it('rejects a package from another agency', async () => {
    m.pkg.mockResolvedValue({ agency_id: 9, is_active: 1 });
    await expect(assignPackageToUser(request)).rejects.toThrow('this organization'); expect(m.getConnection).not.toHaveBeenCalled();
  });
  it('rolls back all assignment items on a persistence failure', async () => {
    m.execute.mockImplementation(async (sql) => {
      if (sql.includes('INSERT INTO tasks')) throw new Error('assignment failed');
      if (sql.startsWith('SELECT id FROM users') || sql.startsWith('SELECT user_id')) return [[{ id: 2 }]];
      return [[]];
    });
    await expect(assignPackageToUser(request)).rejects.toThrow('assignment failed');
    expect(db.rollback).toHaveBeenCalled(); expect(db.commit).not.toHaveBeenCalled();
  });
  it('participates in promotion transaction without committing it', async () => {
    await assignPackageToUser({ ...request, connection: db });
    expect(db.commit).not.toHaveBeenCalled(); expect(db.release).not.toHaveBeenCalled();
  });
  it('adds only documents for the pre-hire workspace and reuses documents from another collection in that phase', async () => {
    m.pkg.mockResolvedValue({ agency_id: 1, is_active: 1, package_type: 'pre_hire' });
    const original = m.execute.getMockImplementation();
    m.execute.mockImplementation(async (sql, values) => {
      if (sql.includes('SELECT id, task_type')) {
        expect(sql).toContain("JSON_EXTRACT(metadata, '$.portalPhase')");
        expect(values).toEqual([2, 1, '10', 'pre_hire']);
        return [[{ task_type: 'document', reference_id: 12 }]];
      }
      return original(sql, values);
    });
    await assignPackageToUser({ ...request, documentsOnly: true, reusePhaseItems: true });
    expect(m.execute.mock.calls.some(([sql]) => /INSERT INTO tasks|INSERT INTO user_tracks/.test(sql))).toBe(false);
  });

});

it('assigns shared and job-specific training through the same deduplicated onboarding transaction', async () => {
  await assignPackageToUser({ ...request, additionalModules: [11, 33, 44], additionalTracks: [22], reusePhaseItems: true });
  const inserts = m.execute.mock.calls.filter(([sql, params]) => sql.includes('INSERT INTO tasks') && params[0] === 'training');
  expect(inserts.map(([, params]) => params[7]).sort()).toEqual([11, 33, 44]);
  expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO user_tracks'), [2, 22, 1, 3]);
  expect(inserts.every(([, params]) => JSON.parse(params[8]).portalPhase === 'onboarding')).toBe(true);
});
it('rejects additional training focuses belonging to another organization', async () => {
  m.track.mockResolvedValue({ id: 22, agency_id: 9, is_active: 1 });
  await expect(assignPackageToUser({ ...request, additionalTracks: [22] })).rejects.toMatchObject({ status: 400 });
  expect(m.getConnection).not.toHaveBeenCalled();
});

it('layers the approved standard documents on top of any selected role collection, once per template', async () => {
  m.docs.mockResolvedValue([{ document_template_id: 12, action_type: 'signature' }, { document_template_id: 17 }]);
  await assignPackageToUser({ ...request, reusePhaseItems: true, additionalDocuments: [12, 16],
    standardDocuments: [{ id: 12, action: 'review' }, { id: 16, action: 'signature' }] });
  const documents = m.execute.mock.calls.filter(([sql, values]) => sql.includes('INSERT INTO tasks') && values[0] === 'document');
  expect(documents.map(([, values]) => [values[7], values[1]])).toEqual([[12, 'review'], [16, 'signature'], [17, 'signature']]);
});

it('rejects an incomplete or unavailable standard packet before assigning any tasks', async () => {
  const original = m.execute.getMockImplementation();
  m.execute.mockImplementation(async (sql, params) => {
    if (sql.startsWith('SELECT prehire_settings')) return [[{ prehire_settings: { standard_onboarding_document_ids: [16] } }]];
    if (sql.includes('FROM document_templates')) {
      expect(sql).toContain('WHERE agency_id=?');
      expect(params).toEqual([1, 16]);
      return [[]];
    }
    return original(sql, params);
  });
  await expect(assignPackageToUser(request)).rejects.toMatchObject({ status: 400 });
  expect(m.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO tasks'))).toBe(false);
});
