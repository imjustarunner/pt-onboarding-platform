import pool from '../config/database.js';
import { handbookTenant } from './handbookTenant.js';
import { trainingDefinitionsFor, learnerDefinition } from './documentTrainingContent.js';
import { documentTrainingCourse } from './companyDocumentLearning.service.js';
import { trainingPackagesEnabled, publishedTrainingPackage } from './trainingPackageRegistry.service.js';
import { validateTrainingPackage, assertPackagePublicationContext, packageHash, packageBook, packageDefinition, packageMedia, isBundleReference } from '../training-packages/contract.js';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const json = value => typeof value === 'string' ? JSON.parse(value) : value;
function enabled() { if (!trainingPackagesEnabled()) fail('Training package import is not enabled. Apply its migration and enable TRAINING_PACKAGE_IMPORT_ENABLED.', 503); }
async function agencyRow(agencyId, db, lock = false) {
  const [[agency]] = await db.execute(`SELECT id, slug, name FROM agencies WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [Number(agencyId)]);
  if (!agency) fail('Company not found.', 404);
  return agency;
}
async function checkedContext(p, agency, db, { lockSource = false } = {}) {
  // Existing policy publication and review use this same row lock. Keep the
  // baseline comparison atomic with those workflows, not just with imports.
  // In this transaction's REPEATABLE READ, an absent unique-key lookup also locks
  // the gap until commit; a concurrent first source publication must wait.
  if (lockSource) await db.execute('SELECT id FROM company_reference_documents WHERE agency_id = ? AND document_key = ? FOR UPDATE', [agency.id, p.target.documentKey]);
  const [[identity]] = await db.execute('SELECT document_key FROM training_package_registry WHERE agency_id = ? AND package_id = ?', [agency.id, p.packageId]);
  if (identity && identity.document_key !== p.target.documentKey) fail('This package identity is already registered to a different training key.', 409);
  const imported = await publishedTrainingPackage(agency.id, p.target.documentKey, db);
  const knownKey = trainingDefinitionsFor(agency).some(d => d.documentKey === p.target.documentKey);
  const baseline = knownKey || imported ? await documentTrainingCourse(agency, p.target.documentKey, db, { ignorePackage: knownKey }) : null;
  if (baseline?.status && !['ready', 'beta'].includes(baseline.status)) fail('Review the current official guide questions against its source before importing a package.', 409);
  const context = assertPackagePublicationContext(p, { tenant: handbookTenant(agency) || agency.slug, knownKey, baseline, currentPackage: imported?.package });
  // Do not allow a source-preserved declaration to bypass policy review on a
  // brand new course merely because there is no previous source to compare.
  const requiresPolicyReview = context.sourceChanged || p.source.approvalStatus === 'proposed';
  const [active] = await db.execute("SELECT id, course_revision FROM company_document_learning WHERE agency_id = ? AND document_key = ? AND status = 'in_progress'", [agency.id, p.target.documentKey]);
  const [[completed]] = await db.execute("SELECT COUNT(*) AS count FROM company_document_learning WHERE agency_id = ? AND document_key = ? AND status = 'completed'", [agency.id, p.target.documentKey]);
  return {
    baselineHash: baseline ? packageHash({ book: baseline.book, definition: baseline.definition }) : null,
    impact: { policy: 'preserve_pinned', activeEnrollmentCount: active.length, completedEnrollmentCount: Number(completed?.count || 0), automaticReassignments: 0, existingLearnersUnchanged: true, sourceChanged: context.sourceChanged, requiresPolicyReview }
  };
}
function summary(p) {
  return { documentKey: p.target.documentKey, packageId: p.packageId, packageVersion: p.packageVersion, title: p.metadata.title, kind: p.release.kind, engine: 'guide_learning', lessons: p.presentation.lessons.length, sourceSections: p.book.sections.length, requiredSections: p.definition.requiredSections.length, reflections: p.definition.questions.length, completionMode: 'reflection', acknowledgment: false };
}
function warnings(p) {
  const notes = ['Existing enrollment IDs, progress, attempts, completion receipts and paid time stay unchanged. New starts use the published package.', 'Media URLs are references. This import does not upload, fetch, or verify that referenced files exist.'];
  if (p.source.approvalStatus === 'proposed') notes.push('Proposed source content requires explicit policy/content approval before publication.');
  if (p.release.kind === 'new_training') notes.push('New trainings are optional in discovery. Required onboarding configuration is unchanged; use the existing assignment workflow.');
  if (p.presentation.lessons.some(l => l.blocks.some(b => b.provenance === 'proposed'))) notes.push('Supplementary blocks are proposed teaching material; review every explanation, image, and interaction.');
  return notes;
}
export async function validatePackageForAgency(agencyId, input, db = pool) {
  enabled();
  const p = validateTrainingPackage(input);
  assertSingleFileMedia(p);
  return validatePreparedEdition(agencyId, p, db);
}
async function validatePreparedEdition(agencyId, p, db) {
  const agency = await agencyRow(agencyId, db), context = await checkedContext(p, agency, db);
  return { packageHash: packageHash(p), summary: summary(p), warnings: warnings(p), impact: context.impact, canStage: true };
}
function assertSingleFileMedia(p) {
  if (packageMedia(p).some(({ record, key }) => isBundleReference(record[key]))) {
    fail('Upload the training ZIP to include bundled media.');
  }
}
export async function inspectBundleEdition(agencyId, p, db = pool) {
  enabled();
  const hash = packageHash(p);
  const [[previous]] = await db.execute(
    'SELECT id, status, package_hash FROM training_package_releases WHERE agency_id = ? AND document_key = ? AND package_version = ?',
    [agencyId, p.target.documentKey, p.packageVersion]
  );
  if (!previous) return validatePreparedEdition(agencyId, p, db);
  if (hash !== previous.package_hash) fail('This edition already exists with different content. Increment its version.', 409);
  return { id: previous.id, status: previous.status, packageHash: hash, summary: summary(p), canStage: false };
}
async function transaction(agencyId, action) {
  enabled(); const db = await pool.getConnection();
  try { await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'); await db.beginTransaction(); const agency = await agencyRow(agencyId, db, true); const result = await action(db, agency); await db.commit(); return result; }
  catch (e) { await db.rollback(); throw e; }
  finally { db.release(); }
}
export async function stageTrainingPackage(agencyId, actorId, input, { beforeInsert } = {}) {
  const p = validateTrainingPackage(input), hash = packageHash(p);
  if (!beforeInsert) assertSingleFileMedia(p);
  return transaction(agencyId, async (db, agency) => {
    const [[previous]] = await db.execute('SELECT * FROM training_package_releases WHERE agency_id = ? AND document_key = ? AND package_version = ? FOR UPDATE', [agency.id, p.target.documentKey, p.packageVersion]);
    if (previous) {
      if (previous.package_hash !== hash) fail('This package version already exists with different content. Increment packageVersion before staging a revised draft.', 409);
      return { id: previous.id, status: previous.status, packageHash: hash, summary: summary(p), warnings: warnings(p), existing: true };
    }
    const context = await checkedContext(p, agency, db, { lockSource: true });
    await beforeInsert?.();
    const [result] = await db.execute(`INSERT INTO training_package_releases (agency_id, document_key, package_id, package_version, package_hash, package_json, baseline_hash, created_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [agency.id, p.target.documentKey, p.packageId, p.packageVersion, hash, JSON.stringify(p), context.baselineHash, actorId]);
    return { id: result.insertId, status: 'draft', packageHash: hash, summary: summary(p), warnings: warnings(p), impact: context.impact };
  });
}
export async function trainingPackageDraft(agencyId, draftId, db = pool) {
  enabled(); if (!Number.isSafeInteger(Number(draftId)) || Number(draftId) < 1) fail('Draft not found.', 404);
  const [[row]] = await db.execute('SELECT * FROM training_package_releases WHERE id = ? AND agency_id = ?', [Number(draftId), Number(agencyId)]);
  if (!row) fail('Draft not found.', 404);
  const p = json(row.package_json), definition = packageDefinition(p, row.package_hash);
  const previewDefinition = packageMedia(p).some(({ record, key }) => isBundleReference(record[key]))
    ? await (await import('../training-packages/bundleMedia.js')).resolvePackageMedia(agencyId, definition)
    : definition;
  const agency = await agencyRow(agencyId, db);
  let impact = null, conflict = null;
  if (row.status === 'draft') {
    try { impact = (await checkedContext(p, agency, db)).impact; }
    catch (e) { if (e.status !== 409) throw e; conflict = e.message; }
  }
  return { id: row.id, status: row.status, packageHash: row.package_hash, package: p, summary: summary(p), warnings: warnings(p), impact, conflict,
    previewLesson: { id: `package-preview-${row.id}`, key: p.target.documentKey, status: 'in_progress', purpose: 'practice', courseRevision: row.package_hash, book: packageBook(p), definition: { ...learnerDefinition(previewDefinition), passingScore: undefined, completionMode: 'reflection' }, readSections: [], reflections: [], attempts: [], paid: false, capabilities: { resumeCheckpoint: false, previewOnly: true } } };
}
export async function listTrainingPackages(agencyId) {
  enabled();
  const [rows] = await pool.execute(`SELECT id, document_key, package_id, package_version, package_hash, status, created_at, published_at,
    JSON_UNQUOTE(JSON_EXTRACT(package_json, '$.metadata.title')) AS title
    FROM training_package_releases WHERE agency_id = ? ORDER BY id DESC LIMIT 100`, [Number(agencyId)]);
  return { packages: rows };
}
export async function publishTrainingPackage(agencyId, actorId, draftId, input) {
  if (!Number.isSafeInteger(Number(draftId)) || Number(draftId) < 1) fail('Draft not found.', 404);
  return transaction(agencyId, async (db, agency) => {
    const [[row]] = await db.execute('SELECT * FROM training_package_releases WHERE id = ? AND agency_id = ? FOR UPDATE', [Number(draftId), agency.id]);
    if (!row) fail('Draft not found.', 404);
    if (input.expectedPackageHash !== row.package_hash) fail('The reviewed package does not match this draft. Reload and review it.', 409);
    if (row.status === 'published') return { id: row.id, status: 'published', documentKey: row.document_key, packageVersion: row.package_version, packageHash: row.package_hash, existing: true, existingLearnersUnchanged: true };
    if (input.reviewAccepted !== true) fail('Review the complete content and preview before publishing.');
    const p = validateTrainingPackage(json(row.package_json)), context = await checkedContext(p, agency, db, { lockSource: true });
    if (context.baselineHash !== row.baseline_hash) fail('The source course changed after this draft was staged. Rebuild and stage a new package version against the current source.', 409);
    if (context.impact.requiresPolicyReview && input.policyReviewAccepted !== true) fail('Explicit policy/content review is required for new or revised source material.');
    const review = { packageHash: row.package_hash, reviewAccepted: true, policyReviewAccepted: input.policyReviewAccepted === true, sourceApprovalStatus: p.source.approvalStatus, inProgressPolicy: 'preserve_pinned', impact: context.impact };
    await db.execute("UPDATE training_package_releases SET status = 'published', reviewed_by_user_id = ?, review_json = ?, published_at = CURRENT_TIMESTAMP WHERE id = ? AND agency_id = ? AND status = 'draft'", [actorId, JSON.stringify(review), row.id, agency.id]);
    await db.execute(`INSERT INTO training_package_registry (agency_id, document_key, package_id, current_release_id) VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE current_release_id = VALUES(current_release_id)`, [agency.id, p.target.documentKey, p.packageId, row.id]);
    return { id: row.id, status: 'published', documentKey: p.target.documentKey, packageVersion: p.packageVersion, packageHash: row.package_hash, existingLearnersUnchanged: true };
  });
}
