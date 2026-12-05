import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as contract from '../contract.js';
import { loadSource } from './vm-helper.js';

const fixture = JSON.parse(await readFile(new URL('../__fixtures__/example.json', import.meta.url), 'utf8'));
async function harness() {
  const pkg = structuredClone(fixture);
  const release = { document_key: pkg.target.documentKey, package: pkg, package_hash: contract.packageHash(pkg) };
  const state = { published: true, packet: {}, job: {}, closed: false, records: [], enrollments: [], writes: [], status: 'ONBOARDING' };
  const agency = { id: 42, name: 'Review Company', slug: 'itsco', prehire_settings: {} };
  const user = { id: 23, role: 'provider', is_active: 1, status: 'ONBOARDING' };
  const imported = row => ({ key: row.document_key, title: row.package.metadata.title, status: 'ready', revision: row.package_hash, definition: contract.packageDefinition(row.package, row.package_hash), book: contract.packageBook(row.package), importedPackage: true });
  const db = {
    async getConnection() { return this; }, async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql, values = []) {
      if (sql.startsWith('SELECT id, name, slug')) return [[{ ...agency, id: values[0] }]];
      if (sql.startsWith('SELECT * FROM users') || sql.startsWith('SELECT u.*')) return [[{ ...user, status: state.status }]];
      if (sql.startsWith('SELECT expected_school_work')) return [[]];
      if (sql.startsWith('SELECT config_json')) return [[{ config_json: state.packet }]];
      if (sql.startsWith('SELECT onboarding_completed_at')) return [[{ onboarding_completed_at: state.closed ? '2026-12-04' : null }]];
      if (/^SELECT id(?:, (?:unassigned_at, )?assignment_email_status)? FROM company_document_learning/.test(sql)) return [state.enrollments];
      if (sql.startsWith('SELECT id, document_key')) return [state.records];
      if (sql.startsWith('INSERT INTO company_document_learning')) {
        state.writes.push(values);
        return [{ insertId: 100 }];
      }
      throw new Error(`Unexpected SQL ${sql}`);
    }
  };
  const service = await loadSource(new URL('../../services/companyDocumentLearning.service.js', import.meta.url), {
    '../config/database.js': { default: db },
    './trainingPackageRegistry.service.js': {
      trainingPackagesEnabled: () => true,
      publishedTrainingPackages: async agencyId => state.published && agencyId === 42 ? [release] : [],
      publishedTrainingPackage: async (agencyId, key) => state.published && agencyId === 42 && key === release.document_key ? release : null,
      importedTrainingCourse: imported
    },
    '../training-packages/contract.js': contract,
    './hireJobDefaults.service.js': {
      getAppliedJobHireDefaults: async () => state.job,
      resolveOnboardingDefaults: ({ settings, job, packet }) => ({ training: packet.onboardingTraining || { guideRequirements: { ...settings.onboarding_training?.guideRequirements, ...job.onboardingTraining?.guideRequirements } } })
    },
    '../utils/hirePortalWorkflow.js': { jsonObject: value => typeof value === 'string' ? JSON.parse(value) : value || {} },
    './documentAnalytics.service.js': { recordDocumentQuestion: async () => {} },
    './companyReferenceContent.js': { referenceAllowed: () => false, referenceSource: () => null, referenceMetadata: () => ({}) },
    './workplaceHandbookAssistant.service.js': { answerFromHandbook: async () => ({}) },
    './hireJourney.service.js': { recordOnboardingActivity: async () => ({}) },
    './documentTrainingContent.js': {
      trainingDefinitionsFor: () => [], requiredTrainingKeys: () => [], expectedSchoolWork: () => false,
      learnerDefinition: value => value, validateTrainingDefinition: () => {}, trainingMatchesEdition: () => true,
      trainingTemplateForEdition: value => value, trainingHash: contract.packageHash,
      gradeDocumentQuiz: () => {}, validateTrainingHeartbeat: () => {}, trainingCreditSeconds: () => 0
    }
  });
  return { service, state, pkg, db };
}

test('a published imported course remains on-demand and becomes required onboarding only after explicit selection', async () => {
  const { service, state, pkg, db } = await harness();
  const key = pkg.target.documentKey;
  assert.equal((await service.availableTrainingDefinitions({ id: 42 }, db)).length, 1);
  assert.equal((await service.availableTrainingDefinitions({ id: 43 }, db)).length, 0);
  let catalog = await service.guideLearningCatalog(42, 23, db);
  assert.equal(catalog.courses[0].key, key);
  assert.equal(catalog.courses[0].onboardingRequired, false);
  assert.equal((await service.onboardingGuideSteps({ id: 23 }, 42, db)).length, 0);
  state.packet = { onboardingTraining: { guideRequirements: { [key]: true } } };
  catalog = await service.guideLearningCatalog(42, 23, db);
  assert.equal(catalog.courses[0].onboardingRequired, true);
  assert.equal((await service.onboardingGuideSteps({ id: 23 }, 42, db))[0].documentKey, key);
  await assert.rejects(service.assertOnboardingGuideTraining(23, 42, db), error => error.status === 400);
  await service.startGuideLearning(42, 23, key, { purpose: 'onboarding', expectedVersionId: 0, expectedCourseRevision: contract.packageHash(pkg) });
  const snapshot = JSON.parse(state.writes[0][5]);
  assert.equal(snapshot.packageRef.packageVersion, pkg.packageVersion);
  assert.equal(snapshot.packageBook.sections.length, pkg.book.sections.length);
  state.records = [{ id: 100, document_key: key, status: 'completed', definition_json: JSON.stringify(snapshot) }];
  await service.assertOnboardingGuideTraining(23, 42, db);
  state.published = false;
  const closed = await service.onboardingGuideSteps({ id: 23 }, 42, db, { closed: true });
  assert.equal(closed.length, 1);
  assert.equal(closed[0].title, pkg.metadata.title);
  assert.equal(closed[0].complete, true);
});

test('publication or later job defaults do not add requirements to a started employee’s packet', async () => {
  const { service, state, pkg, db } = await harness();
  state.job = { onboardingTraining: { guideRequirements: { [pkg.target.documentKey]: true } } };
  assert.equal((await service.learningContext(42, 23, db)).requiredKeys.length, 0);
  state.packet = { onboardingTraining: { guideRequirements: { [pkg.target.documentKey]: false } } };
  assert.equal((await service.guideLearningCatalog(42, 23, db)).courses[0].onboardingRequired, false);
  state.published = false;
  assert.equal((await service.availableTrainingDefinitions({ id: 42 }, db)).length, 0);
  assert.equal(state.writes.length, 0);
});
