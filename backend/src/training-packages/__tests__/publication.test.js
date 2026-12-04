import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSource } from './vm-helper.js';
import * as contract from '../contract.js';
const fixture = name => JSON.parse(readFileSync(new URL(`../__fixtures__/${name}.json`, import.meta.url), 'utf8'));

async function harness() {
  const pilot = fixture('pilot');
  const state = { releases: [], registry: [], writes: [], sourceLocks: 0, baseline: { book: structuredClone(pilot.book), definition: structuredClone(pilot.definition) }, learners: [{ id: 51, course_revision: 'original-course-revision', definition_json: 'original-snapshot', status: 'in_progress' }, { id: 52, course_revision: 'completed-course-revision', definition_json: 'completed-snapshot', status: 'completed' }], commits: 0, rollbacks: 0 };
  const db = {
    async query(sql) { assert.equal(sql, 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'); },
    async beginTransaction() {}, async commit() { state.commits++; }, async rollback() { state.rollbacks++; }, release() {},
    async execute(sql, v = []) {
      const q = sql.replace(/\s+/g, ' ');
      if (q.startsWith('SELECT id, slug, name FROM agencies')) return [[{ id: v[0], slug: v[0] === 1 ? 'itsco' : 'nlu', name: 'Fixture company' }]];
      if (q.startsWith('SELECT id FROM company_reference_documents')) { assert.ok(q.includes('FOR UPDATE')); state.sourceLocks++; return [[{ id: 70 }]]; }
      if (q.startsWith('SELECT document_key FROM training_package_registry')) return [[state.registry.find(r => r.agency_id === v[0] && r.package_id === v[1])].filter(Boolean)];
      if (q.startsWith('SELECT id, course_revision')) return [[...state.learners.filter(l => l.status === 'in_progress')]];
      if (q.startsWith('SELECT COUNT(*)')) return [[{ count: state.learners.filter(l => l.status === 'completed').length }]];
      if (q.startsWith('SELECT * FROM training_package_releases WHERE agency_id')) return [[state.releases.find(r => r.agency_id === v[0] && r.document_key === v[1] && r.package_version === v[2])].filter(Boolean)];
      if (q.startsWith('SELECT * FROM training_package_releases WHERE id')) return [[state.releases.find(r => r.id === Number(v[0]) && r.agency_id === v[1])].filter(Boolean)];
      if (/^(INSERT|UPDATE|DELETE)/.test(q)) state.writes.push(q);
      if (q.startsWith('INSERT INTO training_package_releases')) {
        const [agency_id, document_key, package_id, package_version, package_hash, package_json, baseline_hash, created_by_user_id] = v;
        const row = { id: state.releases.length + 1, agency_id, document_key, package_id, package_version, package_hash, package_json, baseline_hash, created_by_user_id, status: 'draft' }; state.releases.push(row); return [{ insertId: row.id }];
      }
      if (q.startsWith('UPDATE training_package_releases SET')) { const row = state.releases.find(r => r.id === v[2]); row.status = 'published'; row.reviewed_by_user_id = v[0]; row.review_json = v[1]; return [{ affectedRows: 1 }]; }
      if (q.startsWith('INSERT INTO training_package_registry')) {
        const [agency_id, document_key, package_id, current_release_id] = v, row = state.registry.find(r => r.agency_id === agency_id && r.document_key === document_key);
        if (row) row.current_release_id = current_release_id; else state.registry.push({ agency_id, document_key, package_id, current_release_id }); return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected test SQL ${q}`);
    }
  };
  const published = async (agencyId, key) => {
    const g = state.registry.find(r => r.agency_id === agencyId && r.document_key === key), row = state.releases.find(r => r.id === g?.current_release_id && r.status === 'published');
    return row ? { ...row, package: JSON.parse(row.package_json) } : null;
  };
  const service = await loadSource(new URL('../../services/trainingPackage.service.js', import.meta.url), {
    '../config/database.js': { default: { ...db, getConnection: async () => db } }, './handbookTenant.js': { handbookTenant: a => a.slug },
    './documentTrainingContent.js': { trainingDefinitionsFor: a => a.slug === 'itsco' ? [pilot.definition] : [], learnerDefinition: d => ({ ...d, questions: d.questions.map(({ id, prompt, options, sourceSlug }) => ({ id, prompt, options, sourceSlug })) }) },
    './companyDocumentLearning.service.js': { documentTrainingCourse: async (agency, key, db, { ignorePackage = false } = {}) => { if (ignorePackage) return state.baseline; const row = await published(agency.id, key); return row ? { book: contract.packageBook(row.package), definition: contract.packageDefinition(row.package, row.package_hash) } : state.baseline; } },
    './trainingPackageRegistry.service.js': { trainingPackagesEnabled: () => true, publishedTrainingPackage: published }, '../training-packages/contract.js': contract
  });
  return { service, state, pilot, published };
}
test('staging is idempotent, remains private to review, and preserves all learner records', async () => {
  const { service, state, pilot, published } = await harness(), before = JSON.stringify(state.learners);
  const draft = await service.stageTrainingPackage(1, 9, pilot), again = await service.stageTrainingPackage(1, 9, pilot);
  assert.equal(draft.status, 'draft'); assert.equal(again.id, draft.id); assert.equal(state.releases.length, 1); assert.equal(await published(1, pilot.target.documentKey), null);
  assert.equal(JSON.stringify(state.learners), before); assert.equal(state.sourceLocks, 1);
  const changed = structuredClone(pilot); changed.metadata.title += ' changed';
  await assert.rejects(service.stageTrainingPackage(1, 9, changed), e => e.status === 409);
});
test('review binds publication to the exact hash, activates only new starts, and is idempotent', async () => {
  const { service, state, pilot, published } = await harness(), before = JSON.stringify(state.learners);
  const draft = await service.stageTrainingPackage(1, 9, pilot);
  await assert.rejects(service.publishTrainingPackage(1, 9, draft.id, { expectedPackageHash: 'wrong', reviewAccepted: true }), e => e.status === 409);
  await assert.rejects(service.publishTrainingPackage(1, 9, draft.id, { expectedPackageHash: draft.packageHash }), e => e.status === 400);
  const result = await service.publishTrainingPackage(1, 9, draft.id, { expectedPackageHash: draft.packageHash, reviewAccepted: true });
  assert.equal(result.status, 'published'); assert.ok(await published(1, pilot.target.documentKey));
  const count = state.writes.length;
  const replay = await service.publishTrainingPackage(1, 9, draft.id, { expectedPackageHash: draft.packageHash, reviewAccepted: true });
  assert.equal(replay.existing, true); assert.equal(state.writes.length, count); assert.equal(JSON.stringify(state.learners), before);
  assert.equal(state.writes.some(q => /UPDATE company_document_learning|DELETE /.test(q)), false);
});
test('new course needs explicit policy/content approval; package cannot become onboarding-required', async () => {
  const { service, state } = await harness(), p = fixture('example'), draft = await service.stageTrainingPackage(1, 9, p);
  assert.equal(draft.impact.requiresPolicyReview, true); assert.equal(draft.impact.automaticReassignments, 0);
  await assert.rejects(service.publishTrainingPackage(1, 9, draft.id, { expectedPackageHash: draft.packageHash, reviewAccepted: true }), e => e.status === 400);
  assert.equal(state.registry.length, 0);
  await service.publishTrainingPackage(1, 9, draft.id, { expectedPackageHash: draft.packageHash, reviewAccepted: true, policyReviewAccepted: true });
  assert.equal(state.registry.length, 1); assert.equal(state.writes.some(q => /onboarding|user_progress|quiz_attempts|acknowledgments/.test(q)), false);
});
test('changed policy baseline blocks stale publication; drafts are organization scoped', async () => {
  const { service, state, pilot } = await harness(), draft = await service.stageTrainingPackage(1, 9, pilot);
  await assert.rejects(service.trainingPackageDraft(2, draft.id), e => e.status === 404);
  await assert.rejects(service.publishTrainingPackage(2, 9, draft.id, { expectedPackageHash: draft.packageHash, reviewAccepted: true }), e => e.status === 404);
  state.baseline.definition.title = 'Updated official source';
  await assert.rejects(service.publishTrainingPackage(1, 9, draft.id, { expectedPackageHash: draft.packageHash, reviewAccepted: true }), e => e.status === 409 && /source course changed/.test(e.message));
  assert.equal(state.registry.length, 0);
});
test('package identity cannot hijack another training registry key', async () => {
  const { service, state } = await harness(), p = fixture('example');
  state.registry.push({ agency_id: 1, document_key: 'different-training', package_id: p.packageId, current_release_id: 999 });
  await assert.rejects(service.stageTrainingPackage(1, 9, p), e => e.status === 409 && /different training key/.test(e.message));
  assert.equal(state.releases.length, 0);
});

async function controllerHarness({ current = { id: 9, role: 'admin', status: 'ACTIVE', is_active: 1, is_archived: 0 }, allowedAgency = 1 } = {}) {
  const calls = [];
  const controller = await loadSource(new URL('../../controllers/trainingPackage.controller.js', import.meta.url), {
    '../models/User.model.js': { default: { findById: async () => current } },
    '../services/companyReferenceDocuments.service.js': { assertReferenceAccess: async (actor, agency, options) => { calls.push({ actor, agency, options }); if (actor.role !== 'admin' || agency !== allowedAgency || options.manage !== true) throw Object.assign(new Error('Forbidden'), { status: 403 }); } },
    '../services/trainingPackage.service.js': { listTrainingPackages: async () => ({}), validatePackageForAgency: async () => ({}), stageTrainingPackage: async (...args) => { calls.push({ staged: args }); return { id: 1 }; }, trainingPackageDraft: async () => ({}), publishTrainingPackage: async () => ({}) }
  });
  async function stage(agency = 1, jwtRole = 'super_admin') {
    let result, error, headers;
    await controller.stage({ query: { agencyId: agency }, body: { package: fixture('example') }, user: { id: 9, role: jwtRole } }, { set: (...h) => { headers = h; }, json: r => { result = r; } }, e => { error = e; });
    return { result, error, headers };
  }
  return { stage, calls };
}
test('import controller re-resolves role and delegates company management authorization before mutation', async () => {
  const h = await controllerHarness(); assert.equal((await h.stage()).result.id, 1); assert.equal(h.calls[0].actor.role, 'admin'); assert.equal(h.calls[0].options.manage, true);
  const denied = await controllerHarness({ current: { id: 9, role: 'provider', status: 'ACTIVE', is_active: 1, is_archived: 0 } });
  assert.equal((await denied.stage()).error.status, 403); assert.equal(denied.calls.some(c => c.staged), false);
  const wrongAgency = await controllerHarness(); assert.equal((await wrongAgency.stage(2)).error.status, 403); assert.equal(wrongAgency.calls.some(c => c.staged), false);
});
test('inactive, archived, terminated and missing actors cannot manage package drafts', async () => {
  for (const current of [null, { is_active: 0 }, { is_active: 1, is_archived: 1 }, { is_active: 1, terminated_at: '2026-12-01' }]) {
    const h = await controllerHarness({ current }); assert.equal((await h.stage()).error.status, 403); assert.equal(h.calls.length, 0);
  }
});
