import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as crypto from 'node:crypto';
import { loadSource } from './vm-helper.js';
import * as contract from '../contract.js';
import { decisionPackage } from './decision-fixture.js';

const fixture = () => JSON.parse(fs.readFileSync(new URL('../__fixtures__/pilot.json', import.meta.url), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));
async function definitions() {
  return loadSource(new URL('../../services/documentTrainingContent.js', import.meta.url), {
    // Exercise the real definition helpers with a tracked synthetic definition.
    // Unit checks do not require the separately authenticated official library.
    'node:fs': { readFileSync: () => JSON.stringify(fixture().definition) }, 'node:crypto': crypto,
    './handbookTenant.js': { handbookTenant: a => a.slug }, './companyReferenceContent.js': { referenceAllowed: () => true },
    '../utils/hireClinicalProfile.js': { needsClinicalProfile: () => false }, '../utils/credentialNormalization.js': { isBachelorsCredentialText: () => false },
    '../content/programRateTrainingAmendment.js': { applyProgramRateTrainingAmendment: d => d },
    '../content/providerGuideTrainingAmendment.js': { applyProviderGuideTrainingAmendment: d => d }
  });
}
async function harness({ sourceCatalog = false, packageInput = null } = {}) {
  const p = packageInput || fixture(), d = await definitions(), revision = contract.packageHash(p);
  const state = { user: { id: 10, status: 'ACTIVE', is_active: 1, is_archived: 0 }, row: { id: 100, agency_id: 1, user_id: 10, document_key: p.target.documentKey, version_id: 0, course_revision: revision, definition_json: JSON.stringify({ ...contract.packageDefinition(p), packageBook: contract.packageBook(p) }), read_sections_json: '[]', status: 'in_progress', purpose: 'practice' }, attempts: [], checkpoint: null, writes: [], commits: 0, rollbacks: 0, sourceBook: structuredClone(p.book), sourceDefinition: structuredClone(p.definition) };
  const db = {
    async beginTransaction() {}, async commit() { state.commits++; }, async rollback() { state.rollbacks++; }, release() {},
    async execute(sql, values = []) {
      const q = sql.replace(/\s+/g, ' ');
      if (q.startsWith('SELECT * FROM users WHERE id')) return [[values[0] === state.user.id ? state.user : null].filter(Boolean)];
      if (q.startsWith('SELECT id, name, slug, prehire_settings FROM agencies')) return [[{ id: values[0], slug: values[0] === 1 ? 'itsco' : 'nlu' }]];
      if (q.startsWith('SELECT u.*')) return [[values[0] === state.user.id && values[1] === 1 ? state.user : null].filter(Boolean)];
      if (q.startsWith('SELECT expected_school_work') || q.startsWith('SELECT config_json')) return [[]];
      if (q.startsWith('SELECT * FROM company_document_learning WHERE id')) return [[Number(values[0]) === state.row.id && values[1] === state.row.agency_id && values[2] === state.row.user_id ? state.row : null].filter(Boolean)];
      if (q.startsWith('SELECT id, result_json')) return [[...state.attempts].reverse()];
      if (q.startsWith('SELECT work_date')) return [[]];
      if (q.startsWith('SELECT slide_id')) return [[state.checkpoint].filter(Boolean)];
      if (q.startsWith('SELECT result_json')) return [[state.attempts.find(a => a.learning_id === values[0] && a.request_key === values[1])].filter(Boolean)];
      if (q.startsWith('SELECT v.* FROM company_reference_documents')) return [[{ id: 7, version_number: 2, is_draft: 0, metadata_json: JSON.stringify(state.sourceBook.metadata), sections_json: JSON.stringify(state.sourceBook.sections) }]];
      if (q.startsWith('SELECT * FROM company_document_training_reviews')) return [[{ definition_json: JSON.stringify(state.sourceDefinition) }]];
      if (/^(INSERT|UPDATE|DELETE)/.test(q)) state.writes.push(q);
      if (q.startsWith('UPDATE company_document_learning SET read_sections')) { state.row.read_sections_json = values[0]; return [{ affectedRows: 1 }]; }
      if (q.startsWith('INSERT INTO company_document_learning_checkpoints')) { state.checkpoint = { slide_id: values[2], updated_at: '2026-12-03T10:00:00Z' }; return [{ affectedRows: 1 }]; }
      if (q.startsWith('INSERT INTO company_document_learning_attempts')) {
        const [learning_id, request_key, answers_json, result_json] = values, old = state.attempts.find(a => a.learning_id === learning_id && a.request_key === request_key);
        if (old) Object.assign(old, { answers_json, result_json }); else state.attempts.push({ id: state.attempts.length + 1, learning_id, request_key, answers_json, result_json });
        return [{ insertId: state.attempts.length }];
      }
      if (q.startsWith("UPDATE company_document_learning SET status = 'completed'")) { state.row.status = 'completed'; state.row.completed_at = '2026-12-03T10:00:00Z'; return [{ affectedRows: 1 }]; }
      throw new Error(`Uncovered test SQL: ${q}`);
    }
  };
  const pool = { ...db, getConnection: async () => db };
  const service = await loadSource(new URL('../../services/companyDocumentLearning.service.js', import.meta.url), {
    '../config/database.js': { default: pool },
    './trainingPackageRegistry.service.js': { trainingPackagesEnabled: () => true, publishedTrainingPackage: async () => sourceCatalog ? { package: p, package_hash: revision } : null, publishedTrainingPackages: async () => [], importedTrainingCourse: row => ({ key: p.target.documentKey, title: p.metadata.title, status: 'ready', definition: contract.packageDefinition(row.package), book: contract.packageBook(row.package), revision, importedPackage: true }) },
    '../training-packages/contract.js': contract,
    './hireJobDefaults.service.js': { getAppliedJobHireDefaults: async () => ({}), resolveOnboardingDefaults: () => ({ training: { guideRequirements: {} } }) },
    '../utils/hirePortalWorkflow.js': { jsonObject: v => typeof v === 'string' ? JSON.parse(v) : v || {} },
    './documentAnalytics.service.js': { recordDocumentQuestion: async () => {} },
    './companyReferenceContent.js': { referenceAllowed: () => true, referenceSource: () => null, referenceMetadata: () => ({}) },
    './workplaceHandbookAssistant.service.js': { answerFromHandbook: async () => ({}) }, './hireJourney.service.js': { recordOnboardingActivity: async () => ({}) },
    './documentTrainingContent.js': { ...d, trainingDefinitionsFor: () => sourceCatalog ? [p.definition] : [], requiredTrainingKeys: () => [], expectedSchoolWork: () => false }
  });
  return { service, state, p, revision, definitions: d };
}

test('durable checkpoint stores location only and detail resumes the pinned edition without exposing answers', async () => {
  const { service, state, revision } = await harness(), before = state.row.definition_json;
  await service.saveGuideCheckpoint(1, 10, 100, { slideId: 'safety-and-purpose:1', expectedCourseRevision: revision });
  const detail = await service.guideLearningDetail(1, 10, 100);
  assert.equal(detail.resumeCheckpoint.slideId, 'safety-and-purpose:1'); assert.equal(detail.courseRevision, revision);
  assert.equal(detail.definition.questions[0].correctAnswer, undefined); assert.equal(detail.definition.packageBook, undefined);
  assert.equal(detail.definition.passingScore, undefined); assert.equal(detail.definition.completionMode, 'reflection');
  assert.equal(state.row.read_sections_json, '[]'); assert.equal(state.row.definition_json, before); assert.equal(state.attempts.length, 0);
});
test('cross-company/user checkpoint access is denied before any progress mutation', async () => {
  const { service, state, revision } = await harness();
  await assert.rejects(service.saveGuideCheckpoint(2, 10, 100, { slideId: 'emergency', expectedCourseRevision: revision }), e => e.status === 403);
  await assert.rejects(service.saveGuideCheckpoint(1, 11, 100, { slideId: 'emergency', expectedCourseRevision: revision }), e => e.status === 404);
  assert.equal(state.writes.length, 0);
});
test('failed or stale checkpoint writes cannot change completion or enrolled content', async () => {
  const { service, state } = await harness(), before = state.row.definition_json;
  await assert.rejects(service.saveGuideCheckpoint(1, 10, 100, { slideId: 'emergency', expectedCourseRevision: 'stale' }), e => e.status === 409);
  assert.equal(state.writes.length, 0); assert.equal(state.row.definition_json, before); assert.equal(state.row.status, 'in_progress');
});
test('reading and reflection gates are server enforced and optional sections are not new requirements', async () => {
  const { service, state } = await harness();
  await assert.rejects(service.revealGuideReflection(1, 10, 100, { questionId: 'emergency', answer: 0 }), e => e.status === 400);
  await assert.rejects(service.markGuideReading(1, 10, 100, 'not-a-section'), e => e.status === 400);
  await service.markGuideReading(1, 10, 100, 'safety-and-purpose');
  await service.markGuideReading(1, 10, 100, 'safety-and-purpose');
  const feedback = await service.revealGuideReflection(1, 10, 100, { questionId: 'emergency', answer: 0 });
  assert.equal(feedback.correctAnswer, 1); assert.equal(feedback.selectedAnswer, 0);
  assert.equal(JSON.parse(state.row.read_sections_json).length, 1); assert.equal(state.row.status, 'in_progress');
});
test('completion requires all reading and valid responses; reflection has no pass/fail gate', async () => {
  const { service, state, p } = await harness(), input = { requestKey: 'complete-request-000001', answers: p.definition.questions.map(q => (q.correctAnswer + 1) % q.options.length) };
  await assert.rejects(service.submitGuideQuiz(1, 10, 100, input), e => e.status === 400);
  for (const slug of p.definition.requiredSections) await service.markGuideReading(1, 10, 100, slug);
  await assert.rejects(service.submitGuideQuiz(1, 10, 100, { ...input, answers: [] }), e => e.status === 400);
  const result = await service.submitGuideQuiz(1, 10, 100, input);
  assert.equal(result.completed, true); assert.equal(result.score, undefined); assert.equal(result.passed, undefined);
  assert.equal(state.row.status, 'completed'); assert.equal(state.attempts.length, 1);
  const replay = await service.submitGuideQuiz(1, 10, 100, input); assert.deepEqual(plain(replay), plain(result)); assert.equal(state.attempts.length, 1);
});
test('completed attempts/history cannot be overwritten by a new submit or checkpoint', async () => {
  const { service, state, p, revision } = await harness(); state.row.read_sections_json = JSON.stringify(p.definition.requiredSections);
  await service.submitGuideQuiz(1, 10, 100, { requestKey: 'complete-request-000002', answers: p.definition.questions.map(q => q.correctAnswer) });
  const history = JSON.stringify(state.attempts), source = state.row.definition_json;
  await assert.rejects(service.submitGuideQuiz(1, 10, 100, { requestKey: 'complete-request-000003', answers: p.definition.questions.map(() => 0) }), e => e.status === 409);
  await assert.rejects(service.saveGuideCheckpoint(1, 10, 100, { slideId: 'finish', expectedCourseRevision: revision }), e => e.status === 409);
  assert.equal(JSON.stringify(state.attempts), history); assert.equal(state.row.definition_json, source);
});
test('schema 1.1 exploration saves only location and adds no required activity or score', async () => {
  const { service, state, p, revision } = await harness({ packageInput: decisionPackage() }), before = state.row.definition_json;
  await service.saveGuideCheckpoint(1, 10, 100, { slideId: 'block:first-response-explorer', expectedCourseRevision: revision });
  assert.equal(state.row.read_sections_json, '[]'); assert.equal(state.attempts.length, 0);
  assert.equal(state.row.status, 'in_progress'); assert.equal(state.row.definition_json, before);
  for (const slug of p.definition.requiredSections) await service.markGuideReading(1, 10, 100, slug);
  // The explorer does not submit an answer or add a completion gate.
  const result = await service.submitGuideQuiz(1, 10, 100, { requestKey: 'exploration-complete-001', answers: p.definition.questions.map(q => (q.correctAnswer + 1) % q.options.length) });
  assert.equal(result.completed, true); assert.equal(result.score, undefined); assert.equal(result.passed, undefined);
  assert.equal(state.row.status, 'completed'); assert.equal(state.attempts.length, 1);
  assert.equal(JSON.parse(state.attempts[0].answers_json).length, p.definition.questions.length);
  assert.equal(state.row.definition_json, before);
});
test('inactive or terminated learners cannot save progress', async () => {
  const { service, state } = await harness(); state.user.terminated_at = '2026-12-01';
  await assert.rejects(service.markGuideReading(1, 10, 100, 'safety-and-purpose'), e => e.status === 403);
  assert.equal(state.writes.length, 0);
});
test('official source changes block new starts on stale package while source-review workspace can read the underlying edition', async () => {
  const { service, state, p } = await harness({ sourceCatalog: true });
  const first = await service.documentTrainingCourse({ id: 1, slug: 'itsco' }, p.target.documentKey);
  assert.equal(first.status, 'ready'); assert.equal(first.importedPackage, true);
  state.sourceBook.sections[0].body_html += '<p>New approved policy sentence.</p>';
  state.sourceDefinition.sectionHashes[state.sourceBook.sections[0].slug] = contract.sourceHash(state.sourceBook.sections[0].body_html);
  const blocked = await service.documentTrainingCourse({ id: 1, slug: 'itsco' }, p.target.documentKey);
  assert.equal(blocked.status, 'needs_review');
  const current = await service.documentTrainingCourse({ id: 1, slug: 'itsco' }, p.target.documentKey, undefined, { ignorePackage: true });
  assert.equal(current.status, 'ready'); assert.equal(current.book.version.id, 7); assert.ok(current.book.sections[0].body_html.includes('New approved'));
  const freshRead = await service.readGuide(1, 10, p.target.documentKey);
  assert.equal(freshRead.packageUpdatePending, true); assert.ok(freshRead.book.sections[0].body_html.includes('New approved'));
  const pinned = JSON.parse(state.row.definition_json);
  assert.equal(pinned.packageBook.sections[0].body_html.includes('New approved'), false);
});
