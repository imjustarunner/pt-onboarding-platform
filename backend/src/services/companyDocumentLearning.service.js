import pool from '../config/database.js';
import { trainingPackagesEnabled, publishedTrainingPackage, publishedTrainingPackages, importedTrainingCourse } from './trainingPackageRegistry.service.js';
import { packageDefinition, packageMediaFields, packageSourceMatches, isBundleReference, validateCheckpoint } from '../training-packages/contract.js';
import { getAppliedJobHireDefaults, resolveOnboardingDefaults } from './hireJobDefaults.service.js';
import { jsonObject } from '../utils/hirePortalWorkflow.js';
import { recordDocumentQuestion } from './documentAnalytics.service.js';
import { referenceAllowed, referenceSource, referenceMetadata } from './companyReferenceContent.js';
import { answerFromHandbook } from './workplaceHandbookAssistant.service.js';
import { recordOnboardingActivity } from './hireJourney.service.js';
import { trainingDefinitionsFor, requiredTrainingKeys, expectedSchoolWork, validateTrainingDefinition, trainingMatchesEdition, trainingTemplateForEdition, learnerDefinition, trainingHash, gradeDocumentQuiz, validateTrainingHeartbeat, trainingCreditSeconds } from './documentTrainingContent.js';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const json = (value, fallback = {}) => value == null ? fallback : typeof value === 'string' ? JSON.parse(value) : value;
const activeEmployee = user => ['ACTIVE_EMPLOYEE', 'ACTIVE'].includes(String(user.status || '').toUpperCase()) && ![false, 0, '0'].includes(user.is_active) && ![true, 1, '1'].includes(user.is_archived) && !user.terminated_at;
const canLearn = user => (user.status === 'ONBOARDING' || activeEmployee(user)) && ![false, 0, '0'].includes(user.is_active) && ![true, 1, '1'].includes(user.is_archived) && !user.terminated_at;
const positiveId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const bookFromRow = row => row ? { metadata: json(row.metadata_json), sections: json(row.sections_json, []), version: { id: row.id, version_number: row.version_number, is_draft: row.is_draft } } : null;
async function transaction(userId, action) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[user]] = await db.execute('SELECT * FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (!user) fail('Staff member not found.', 404);
    const result = await action(db, user);
    await db.commit(); return result;
  } catch (e) { await db.rollback(); throw e; }
  finally { db.release(); }
}
export async function learningContext(agencyId, userId, db = pool) {
  if (!positiveId(agencyId) || !positiveId(userId)) fail('Select a company and staff member.');
  const [[agency]] = await db.execute('SELECT id, name, slug, prehire_settings FROM agencies WHERE id = ?', [Number(agencyId)]);
  const [[user]] = await db.execute('SELECT u.*, ua.agency_role, ua.agency_position FROM users u JOIN user_agencies ua ON ua.user_id = u.id WHERE u.id = ? AND ua.agency_id = ?', [Number(userId), Number(agencyId)]);
  if (!agency || !user) fail('Company learning access denied.', 403);
  const definitions = await availableTrainingDefinitions(agency, db);
  let preference = null;
  if (definitions.length) {
    const [[row]] = await db.execute('SELECT expected_school_work FROM company_document_training_preferences WHERE agency_id = ? AND user_id = ?', [agencyId, userId]);
    preference = row?.expected_school_work;
  }
  let requiredKeys = requiredTrainingKeys(agency, user, preference);
  if (definitions.length) {
    const [[row]] = await db.execute('SELECT config_json FROM hire_portal_packets WHERE user_id = ? AND agency_id = ?', [userId, agencyId]);
    const packet = jsonObject(row?.config_json);
    const alreadyStarted = user.status === 'ONBOARDING' || activeEmployee(user);
    const job = packet.onboardingTraining || alreadyStarted ? {} : await getAppliedJobHireDefaults(userId, agencyId, db);
    const { training } = resolveOnboardingDefaults({ settings: alreadyStarted ? {} : jsonObject(agency.prehire_settings), job, packet });
    const known = new Set(definitions.map(d => d.documentKey));
    const keys = new Set(requiredKeys);
    for (const [key, required] of Object.entries(training.guideRequirements)) if (known.has(key)) { if (required) keys.add(key); else keys.delete(key); }
    if(!alreadyStarted && jsonObject(agency.prehire_settings).onboarding_training_review_required===true){
      const {onboardingTrainingCatalog}=await import('./onboardingTrainingReview.service.js');
      const reviewed=await onboardingTrainingCatalog(agencyId,db);
      for(const key of keys)if(!reviewed.items.some(item=>item.kind==='guide'&&item.id===key&&item.ready))keys.delete(key);
    }
    requiredKeys = [...keys];
  }
  return { agency, user, expectedSchoolWork: expectedSchoolWork(agency, user, preference), requiredKeys };
}
async function registered(agency, key, db = pool) {
  const imported = await publishedTrainingPackage(agency.id, key, db);
  if (imported) return packageDefinition(imported.package, imported.package_hash);
  const definition = trainingDefinitionsFor(agency).find(d => d.documentKey === key);
  if (!definition || !referenceAllowed(agency, key)) fail('Training is not available for this company.', 404);
  return definition;
}
function definitionForBook(template, book, reviewed) {
  const supplied = trainingTemplateForEdition(template, book);
  // A stale saved review must not hide supplied questions explicitly reviewed
  // for this exact edition. Unknown content changes still require review.
  return reviewed && trainingMatchesEdition(reviewed, book) ? reviewed
    : trainingMatchesEdition(supplied, book) ? supplied : reviewed || supplied;
}
export async function documentTrainingCourse(agency, key, db = pool, { ignorePackage = false } = {}) {
  const imported = !ignorePackage ? await publishedTrainingPackage(agency.id, key, db) : null;
  if (imported) {
    const course = importedTrainingCourse(imported);
    if (trainingDefinitionsFor(agency).some(d => d.documentKey === key)) {
      const currentSource = await documentTrainingCourse(agency, key, db, { ignorePackage: true });
      if (!['ready', 'beta'].includes(currentSource.status) || !packageSourceMatches(imported.package, currentSource)) return { ...course, status: 'needs_review', reviewReason: 'The official source changed. Review its training and publish an updated package before new learners start.' };
    }
    return course;
  }
  const template = ignorePackage ? trainingDefinitionsFor(agency).find(d => d.documentKey === key) : await registered(agency, key, db);
  if (!template) fail('This course is managed through the training package review workspace.', 409);
  const [[row]] = await db.execute(`SELECT v.* FROM company_reference_documents d JOIN company_reference_versions v
    ON v.id = d.published_version_id AND v.document_id = d.id AND v.is_draft = 0 WHERE d.agency_id = ? AND d.document_key = ?`, [agency.id, key]);
  const book = bookFromRow(row);
  if (!book) {
    const source = referenceSource(agency, key);
    if (!source) return { key, title: template.title, status: 'unpublished', definition: template, book: null };
    // Version 0 denotes a supplied beta snapshot stored with the learning record.
    // It never points at or publishes a mutable company draft.
    const betaBook = { metadata: { ...referenceMetadata(source), beta: true }, sections: source.sections, version: { id: 0, version_number: 0, beta: true } };
    const [[review]] = await db.execute('SELECT * FROM company_document_training_reviews WHERE agency_id = ? AND document_key = ? AND version_id = ?', [agency.id, key, 0]);
    const definition = definitionForBook(template, betaBook, review ? json(review.definition_json) : null);
    return { key, title: definition.title, status: trainingMatchesEdition(definition, betaBook) ? 'beta' : 'needs_review', definition, book: betaBook, sourceRevision: trainingHash(betaBook), revision: trainingHash({ definition, betaBook }) };
  }
  const [[review]] = await db.execute('SELECT * FROM company_document_training_reviews WHERE agency_id = ? AND document_key = ? AND version_id = ?', [agency.id, key, row.id]);
  const [[previousReview]] = !review ? await db.execute('SELECT definition_json FROM company_document_training_reviews WHERE agency_id = ? AND document_key = ? ORDER BY reviewed_at DESC, version_id DESC LIMIT 1', [agency.id, key]) : [[]];
  const reviewed = review ? json(review.definition_json) : previousReview ? json(previousReview.definition_json) : null;
  const definition = definitionForBook(template, book, reviewed);
  const ready = trainingMatchesEdition(definition, book);
  return { key, title: definition.title, status: ready ? 'ready' : 'needs_review', definition, book, revision: trainingHash(definition) };
}
export async function reviewDocumentTraining(agencyId, key, actorId, input) {
  return transaction(actorId, async db => {
    const [[agency]] = await db.execute('SELECT id, name, slug FROM agencies WHERE id = ?', [agencyId]);
    if (!agency) fail('Company not found.', 404);
    if (!trainingDefinitionsFor(agency).some(d => d.documentKey === key)) fail('Package-created training is immutable. Stage a new package version for review.', 409);
    // Serialize quiz approval with publication. A review cannot silently bind to
    // a different document edition while an administrator is saving it.
    const [[document]] = await db.execute('SELECT * FROM company_reference_documents WHERE agency_id = ? AND document_key = ? FOR UPDATE', [agencyId, key]);
    let book;
    const versionId = Number(input.expectedVersionId);
    if (versionId === 0 && !document?.published_version_id) {
      const course = await documentTrainingCourse(agency, key, db, { ignorePackage: true });
      if (!course.book || course.sourceRevision !== input.expectedSourceRevision) fail('The supplied guide changed. Reload before saving its training.', 409);
      book = course.book;
    } else {
      if (!document?.published_version_id || versionId !== Number(document.published_version_id)) fail('The guide changed. Reload before approving its training.', 409);
      const [[row]] = await db.execute('SELECT * FROM company_reference_versions WHERE id = ? AND document_id = ? AND is_draft = 0', [document.published_version_id, document.id]);
      book = bookFromRow(row);
    }
    const definition = validateTrainingDefinition(input.definition, book);
    const revision = trainingHash(definition);
    const [[previous]] = await db.execute('SELECT revision FROM company_document_training_reviews WHERE agency_id = ? AND document_key = ? AND version_id = ? FOR UPDATE', [agencyId, key, versionId]);
    if ((previous?.revision || null) !== (input.expectedReviewRevision || null)) fail('Another administrator changed this training review. Reload it.', 409);
    await db.execute(`INSERT INTO company_document_training_reviews (agency_id, document_key, version_id, definition_json, revision, reviewed_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE definition_json = VALUES(definition_json), revision = VALUES(revision), reviewed_by_user_id = VALUES(reviewed_by_user_id), reviewed_at = CURRENT_TIMESTAMP`,
    [agencyId, key, versionId, JSON.stringify(definition), revision, actorId]);
    return { revision, versionId };
  });
}
export async function trainingReviewWorkspace(agencyId, key) {
  const [[agency]] = await pool.execute('SELECT id, name, slug FROM agencies WHERE id = ?', [agencyId]);
  if (!agency) fail('Company not found.', 404);
  const course = await documentTrainingCourse(agency, key, pool, { ignorePackage: true });
  const [[review]] = course.book ? await pool.execute('SELECT revision FROM company_document_training_reviews WHERE agency_id = ? AND document_key = ? AND version_id = ?', [agencyId, key, course.book.version.id]) : [[]];
  return { ...course, reviewRevision: review?.revision || null };
}
export async function availableTrainingDefinitions(agency, db = pool) {
  const definitions = new Map(trainingDefinitionsFor(agency).map(d => [d.documentKey, d]));
  for (const release of await publishedTrainingPackages(agency.id, db)) {
    definitions.set(release.document_key, {
      ...packageDefinition(release.package, release.package_hash),
      documentKey: release.document_key
    });
  }
  return [...definitions.values()];
}
const studentCourseKey = 'student-training-program-foundations';
const canAssignCourseTo = (user, key) => key !== studentCourseKey ||
  ['intern', 'intern_plus'].includes(String(user.agency_role || user.role || '').trim().toLowerCase());

async function enrollmentSummaries(agencyId, userId, db) {
  const [rows] = await db.execute(`SELECT id, document_key, purpose, status, version_id, started_at, completed_at,
    unassigned_at, assignment_email_status,
    JSON_UNQUOTE(JSON_EXTRACT(definition_json, '$.title')) AS assigned_title,
    JSON_LENGTH(read_sections_json) AS readings_done,
    JSON_LENGTH(JSON_EXTRACT(definition_json, '$.requiredSections')) AS readings_total,
    EXISTS (SELECT 1 FROM company_document_learning_attempts a WHERE a.learning_id = l.id) AS has_attempt,
    EXISTS (SELECT 1 FROM company_document_learning_checkpoints c WHERE c.learning_id = l.id) AS has_checkpoint,
    (SELECT SUM(t.seconds) FROM company_document_learning_time t WHERE t.learning_id = l.id) AS recorded_seconds,
    (SELECT SUM(t.submitted_seconds) FROM company_document_learning_time t WHERE t.learning_id = l.id) AS submitted_seconds
    FROM company_document_learning l WHERE agency_id = ? AND user_id = ? ORDER BY id DESC`, [agencyId, userId]);
  return rows.map(row => {
    const hasStarted = Number(row.readings_done) > 0 || Number(row.recorded_seconds) > 0 ||
      Number(row.has_attempt) > 0 || Number(row.has_checkpoint) > 0;
    const learningStatus = row.unassigned_at ? 'unassigned' : row.status === 'completed' ? 'completed' :
      row.purpose === 'assigned' && !hasStarted ? 'not_started' : 'in_progress';
    return {
      id: row.id, document_key: row.document_key, purpose: row.purpose, status: row.status, learningStatus,
      version_id: row.version_id, started_at: row.started_at, completed_at: row.completed_at, unassigned_at: row.unassigned_at,
      title: row.assigned_title, readingsDone: Number(row.readings_done) || 0, readingsTotal: Number(row.readings_total) || 0,
      recordedSeconds: row.recorded_seconds == null ? null : Number(row.recorded_seconds),
      unsubmittedSeconds: Math.max(0, Number(row.recorded_seconds) - Number(row.submitted_seconds)),
      emailStatus: row.assignment_email_status
    };
  });
}

export async function guideLearningCatalog(agencyId, userId, db = pool, { staff = false } = {}) {
  const context = await learningContext(agencyId, userId, db);
  const definitions = await availableTrainingDefinitions(context.agency, db);
  const enrollments = await enrollmentSummaries(agencyId, userId, db);
  if (!definitions.length) return { courses: [], expectedSchoolWork: false, ...(staff ? { history: enrollments } : {}) };
  const [[journey]] = await db.execute('SELECT onboarding_completed_at FROM hire_journeys WHERE user_id = ? AND agency_id = ?', [userId, agencyId]);
  const courses = [];
  for (const template of definitions) {
    const course = await documentTrainingCourse(context.agency, template.documentKey, db);
    const records = enrollments.filter(e => e.document_key === template.documentKey && !e.unassigned_at);
    courses.push({ key: template.documentKey, title: course.title, description: course.definition.description, status: course.status, betaRevision: course.status === 'beta' ? course.revision : null, version: course.book?.version || null,
      questionCount: course.definition.questions.length, readingCount: course.definition.requiredSections.length, canRead: !!course.book,
      courseRevision: course.revision || null, packageRef: course.definition.packageRef || null, objectives: course.definition.objectives || [], estimatedMinutes: course.definition.estimatedMinutes || null, lessonCount: course.definition.presentation?.lessons?.length || null,
      onboardingDefault: context.requiredKeys.includes(template.documentKey),
      onboardingRequired: context.user.status === 'ONBOARDING' && !!journey && !journey.onboarding_completed_at && context.requiredKeys.includes(template.documentKey),
      ...(staff ? { assignableToLearner: canAssignCourseTo(context.user, template.documentKey) } : {}),
      enrollments: records, libraryPath: course.importedPackage ? null : `/library?companyDocument=${template.documentKey}` });
  }
  return { courses, expectedSchoolWork: context.expectedSchoolWork, learnerStatus: activeEmployee(context.user) ? 'ACTIVE_EMPLOYEE' : context.user.status, ...(staff ? { history: enrollments } : {}) };
}
export async function readGuide(agencyId, userId, key) {
  const context = await learningContext(agencyId, userId);
  if (!canLearn(context.user)) fail('Guides open during onboarding and active employment.', 403);
  let course = await documentTrainingCourse(context.agency, key);
  const packageUpdatePending = course.importedPackage && course.status === 'needs_review';
  // A fresh reference read should show the current official policy. Only an
  // existing enrollment deliberately reads its older immutable assignment.
  if (packageUpdatePending && trainingDefinitionsFor(context.agency).some(d => d.documentKey === key)) course = await documentTrainingCourse(context.agency, key, pool, { ignorePackage: true });
  if (!course.book) fail('People Operations is preparing this guide.', 404);
  // Reading an available edition never creates an enrollment, quiz completion or paid claim.
  return { book: course.book, status: course.status, packageUpdatePending: !!packageUpdatePending };
}
export async function saveTrainingPreference(agencyId, userId, actorId, expected) {
  if (typeof expected !== 'boolean') fail('Choose whether this employee is expected to work in schools.');
  const context = await learningContext(agencyId, userId);
  if (!trainingDefinitionsFor(context.agency).some(d => d.onboardingAudience === 'school')) fail('School training does not apply to this company.', 404);
  return transaction(userId, async db => {
    await db.execute(`INSERT INTO company_document_training_preferences (agency_id, user_id, expected_school_work, updated_by_user_id) VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE expected_school_work = VALUES(expected_school_work), updated_by_user_id = VALUES(updated_by_user_id)`, [agencyId, userId, expected, actorId]);
    return { expectedSchoolWork: expected };
  });
}
export async function startGuideLearning(agencyId, userId, key, input, actorId = null) {
  return transaction(userId, async (db, user) => {
    const context = await learningContext(agencyId, userId, db);
    if (!canLearn(user)) fail('Training is available during onboarding and active employment.', 403);
    const purpose = input.purpose;
    if (!['onboarding', 'assigned', 'practice'].includes(purpose) || (purpose === 'assigned' && !actorId)) fail('Choose an authorized training activity.', 403);
    if (purpose === 'assigned' && !canAssignCourseTo(context.user, key)) fail('This course is available to student-role learners only.', 409);
    await registered(context.agency, key, db);
    if (purpose === 'onboarding') {
      const [[journey]] = await db.execute('SELECT onboarding_completed_at FROM hire_journeys WHERE user_id = ? AND agency_id = ?', [userId, agencyId]);
      if (user.status !== 'ONBOARDING' || !journey || journey.onboarding_completed_at || !context.requiredKeys.includes(key)) fail('This guide is not required in the open onboarding package.', 403);
    }
    if (purpose !== 'onboarding' && !/^[a-zA-Z0-9-]{16,80}$/.test(input.requestKey || '')) fail('A unique training request is required.');
    const assignmentKey = purpose === 'onboarding' ? 'onboarding' : `${purpose}:${input.requestKey}`;
    const [[existing]] = await db.execute('SELECT id, unassigned_at, assignment_email_status FROM company_document_learning WHERE agency_id = ? AND user_id = ? AND document_key = ? AND assignment_key = ?', [agencyId, userId, key, assignmentKey]);
    if (existing?.unassigned_at) fail('This assignment was withdrawn. Refresh before assigning it again.', 409);
    if (existing) return { id: existing.id, ...(purpose === 'assigned' ? { alreadyAssigned: true, emailStatus: existing.assignment_email_status } : {}) };
    if (purpose === 'assigned') {
      const [[open]] = await db.execute("SELECT id, assignment_email_status FROM company_document_learning WHERE agency_id = ? AND user_id = ? AND document_key = ? AND purpose = 'assigned' AND status = 'in_progress' AND unassigned_at IS NULL ORDER BY id DESC LIMIT 1", [agencyId, userId, key]);
      if (open) return { id: open.id, alreadyAssigned: true, emailStatus: open.assignment_email_status };
    }
    const course = await documentTrainingCourse(context.agency, key, db);
    const beta = course.status === 'beta';
    if (course.importedPackage && input.expectedCourseRevision !== course.revision) fail('The course package changed. Reload before starting.', 409);
    if (beta && input.expectedBetaRevision !== course.revision) fail('The beta edition changed. Reload before starting.', 409);
    if (!beta && course.status !== 'ready') fail(course.status === 'unpublished' ? 'Publish the guide before assigning its training.' : 'Review the questions against the current guide before assigning this training.', 409);
    if (Number(input.expectedVersionId) !== Number(course.book.version.id)) fail('The guide edition changed. Reload before starting.', 409);
    const emailStatus = purpose === 'assigned' ? 'queued' : null;
    const [result] = await db.execute(`INSERT INTO company_document_learning (agency_id, user_id, document_key, version_id, course_revision, definition_json, assignment_key, purpose, read_sections_json, assigned_by_user_id, assignment_email_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, JSON_ARRAY(), ?, ?)`, [agencyId, userId, key, course.book.version.id, course.revision, JSON.stringify(course.importedPackage ? { ...course.definition, packageBook: course.book } : beta ? { ...course.definition, betaBook: course.book } : course.definition), assignmentKey, purpose, actorId, emailStatus]);
    return { id: result.insertId, ...(emailStatus ? { alreadyAssigned: false, emailStatus } : {}) };
  });
}

export async function withdrawGuideAssignment(agencyId, userId, id, actorId) {
  if (!positiveId(id)) fail('Assignment not found.', 404);
  return transaction(userId, async db => {
    const [[row]] = await db.execute(`SELECT id, status, unassigned_at FROM company_document_learning
      WHERE id = ? AND agency_id = ? AND user_id = ? AND purpose = 'assigned' FOR UPDATE`, [id, agencyId, userId]);
    if (!row) fail('Assignment not found.', 404);
    if (row.unassigned_at) return { id: row.id, unassigned: true };
    if (row.status === 'completed') fail('Completed training stays in the employee’s history.', 409);
    const [[time]] = await db.execute('SELECT COALESCE(SUM(seconds - submitted_seconds), 0) AS seconds FROM company_document_learning_time WHERE learning_id = ?', [id]);
    if (Number(time.seconds) > 0) fail('The employee has recorded time to submit before this course can be unassigned.', 409);
    await db.execute(`UPDATE company_document_learning SET unassigned_at = UTC_TIMESTAMP(3), unassigned_by_user_id = ?,
      assignment_email_status = IF(assignment_email_status = 'queued', 'cancelled', assignment_email_status)
      WHERE id = ?`, [actorId, id]);
    return { id: row.id, unassigned: true };
  });
}
async function ownedLearning(agencyId, userId, id, db = pool) {
  if (!positiveId(id)) fail('Training not found.', 404);
  const context = await learningContext(agencyId, userId, db);
  const [[row]] = await db.execute('SELECT * FROM company_document_learning WHERE id = ? AND agency_id = ? AND user_id = ?', [id, agencyId, userId]);
  if (!row) fail('Training not found.', 404);
  if (row.unassigned_at) fail('This course assignment was withdrawn.', 410);
  const definition = json(row.definition_json);
  // A server-created immutable package snapshot remains usable even if the
  // feature is later disabled. Agency/user ownership was checked above.
  if (definition.packageRef && definition.packageBook) return { row, book: definition.packageBook, definition, context };
  if (!referenceAllowed(context.agency, row.document_key)) fail('Training not found.', 404);
  await registered(context.agency, row.document_key, db);
  if (Number(row.version_id) === 0 && definition.betaBook) return { row, book: definition.betaBook, definition, context };
  const [[version]] = await db.execute(`SELECT v.* FROM company_reference_versions v JOIN company_reference_documents d ON d.id = v.document_id
    WHERE v.id = ? AND d.agency_id = ? AND d.document_key = ? AND v.is_draft = 0`, [row.version_id, agencyId, row.document_key]);
  if (!version) fail('Assigned guide edition not found.', 404);
  return { row, book: bookFromRow(version), definition: json(row.definition_json), context };
}
export async function guideLearningDetail(agencyId, userId, id) {
  const { row, book, definition, context } = await ownedLearning(agencyId, userId, id);
  const learner = learnerDefinition(definition);
  const presentation = definition.packageRef && packageMediaFields(learner).some(({ record, key }) => isBundleReference(record[key]))
    ? await (await import('../training-packages/bundleMedia.js')).resolvePackageMedia(agencyId, learner)
    : learner;
  const [attempts] = await pool.execute('SELECT id, result_json, created_at FROM company_document_learning_attempts WHERE learning_id = ? ORDER BY id DESC LIMIT 20', [id]);
  const savedResults = attempts.map(a => ({ id: a.id, ...json(a.result_json), createdAt: a.created_at }));
  const [time] = await pool.execute('SELECT work_date, seconds, submitted_seconds, payroll_claim_ids_json FROM company_document_learning_time WHERE learning_id = ? ORDER BY work_date', [id]);
  const [[checkpoint]] = trainingPackagesEnabled() ? await pool.execute('SELECT slide_id, updated_at FROM company_document_learning_checkpoints WHERE learning_id = ? AND course_revision = ?', [row.id, row.course_revision]) : [[]];
  return { id: row.id, key: row.document_key, purpose: row.purpose, status: row.status, completedAt: row.completed_at, courseRevision: row.course_revision, resumeCheckpoint: checkpoint ? { slideId: checkpoint.slide_id, updatedAt: checkpoint.updated_at } : null, capabilities: { resumeCheckpoint: trainingPackagesEnabled(), trainingPackages: trainingPackagesEnabled() },
    book, definition: { ...presentation, passingScore: undefined, completionMode: 'reflection' }, readSections: json(row.read_sections_json, []), attempts: savedResults.filter(a => !a.reflection),
    reflections: savedResults.filter(a => a.reflection).flatMap(a => a.feedback || []),
    paid: row.purpose !== 'practice', onboardingTime: row.purpose !== 'practice' && context.user.status === 'ONBOARDING',
    time: time.map(t => ({ workDate: t.work_date, seconds: t.seconds, submittedSeconds: t.submitted_seconds, claimIds: json(t.payroll_claim_ids_json, []) })) };
}
async function assertOpenLearning(db, user, row) {
  if (!canLearn(user)) fail('Training is closed for this account.', 403);
  if (row.status === 'completed') fail('This training is complete. Start an on-demand review to practice again.', 409);
  if (user.status === 'ONBOARDING' && row.purpose !== 'practice') {
    const [[journey]] = await db.execute('SELECT agency_id, onboarding_completed_at FROM hire_journeys WHERE user_id = ?', [user.id]);
    if (!journey || Number(journey.agency_id) !== Number(row.agency_id)) fail('Use the training assigned by your onboarding company.', 403);
    if (journey.onboarding_completed_at) fail('Onboarding has already been submitted.', 409);
  }
}
export async function saveGuideCheckpoint(agencyId, userId, id, input) {
  if (!trainingPackagesEnabled()) fail('Saved slide positions are not enabled for this company yet.', 503);
  return transaction(userId, async (db, user) => {
    const { row, definition } = await ownedLearning(agencyId, userId, id, db);
    await assertOpenLearning(db, user, row);
    const checkpoint = validateCheckpoint(input, definition, row.course_revision);
    await db.execute(`INSERT INTO company_document_learning_checkpoints (learning_id, course_revision, slide_id) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE course_revision = VALUES(course_revision), slide_id = VALUES(slide_id), updated_at = CURRENT_TIMESTAMP`, [row.id, row.course_revision, checkpoint.slideId]);
    return { slideId: checkpoint.slideId, courseRevision: row.course_revision };
  });
}
export async function markGuideReading(agencyId, userId, id, slug) {
  return transaction(userId, async (db, user) => {
    const { row, definition } = await ownedLearning(agencyId, userId, id, db);
    await assertOpenLearning(db, user, row);
    if (!definition.requiredSections.includes(slug)) fail('Select a required reading section.');
    const read = [...new Set([...json(row.read_sections_json, []), slug])];
    await db.execute('UPDATE company_document_learning SET read_sections_json = ? WHERE id = ?', [JSON.stringify(read), id]);
    return { readSections: read };
  });
}
// Save one scenario at a time. Revealing an explanation never completes the course.
export async function revealGuideReflection(agencyId, userId, id, input) {
  return transaction(userId, async (db, user) => {
    const { row, definition } = await ownedLearning(agencyId, userId, id, db);
    await assertOpenLearning(db, user, row);
    const question = definition.questions.find(q => q.id === input.questionId);
    if (!question || !Number.isInteger(input.answer) || input.answer < 0 || input.answer >= question.options.length) fail('Choose a response to this scenario.');
    if (definition.requiredSections.includes(question.sourceSlug) && !json(row.read_sections_json, []).includes(question.sourceSlug)) fail('Review this topic before revealing its scenario.');
    const feedback = { id: question.id, selectedAnswer: input.answer, correctAnswer: question.correctAnswer, answer: question.options[question.correctAnswer], explanation: question.explanation, sourceSlug: question.sourceSlug, choiceExplanation: question.choiceExplanations?.[input.answer] || null };
    const result = { reflection: true, feedback: [feedback] };
    const requestKey = `reflection-${trainingHash(question.id).slice(0, 40)}`;
    await db.execute(`INSERT INTO company_document_learning_attempts (learning_id, request_key, answers_json, result_json) VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE answers_json = VALUES(answers_json), result_json = VALUES(result_json)`, [id, requestKey, JSON.stringify([input.answer]), JSON.stringify(result)]);
    return feedback;
  });
}
export async function submitGuideQuiz(agencyId, userId, id, input) {
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(input.requestKey || '')) fail('A unique submission request is required.');
  return transaction(userId, async (db, user) => {
    const { row, definition } = await ownedLearning(agencyId, userId, id, db);
    const [[previous]] = await db.execute('SELECT result_json FROM company_document_learning_attempts WHERE learning_id = ? AND request_key = ?', [id, input.requestKey]);
    if (previous) return json(previous.result_json);
    await assertOpenLearning(db, user, row);
    const read = new Set(json(row.read_sections_json, []));
    if (definition.requiredSections.some(slug => !read.has(slug))) fail('Review each core section before revealing the answers.');
    const graded = gradeDocumentQuiz(definition, input.answers);
    const result = { completed: true, reviewed: true, feedback: graded.feedback.map(({ correct, ...feedback }, index) => ({ ...feedback, answer: definition.questions[index].options[feedback.correctAnswer], selectedAnswer: input.answers[index], choiceExplanation: definition.questions[index].choiceExplanations?.[input.answers[index]] || null })) };
    await db.execute('INSERT INTO company_document_learning_attempts (learning_id, request_key, answers_json, result_json) VALUES (?, ?, ?, ?)', [id, input.requestKey, JSON.stringify(input.answers), JSON.stringify(result)]);
    await db.execute("UPDATE company_document_learning SET status = 'completed', completed_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
    return result;
  });
}
export async function answerGuideLearning(agencyId, userId, id, input) {
  const { book, row } = await ownedLearning(agencyId, userId, id);
  if (Number(input.expectedVersionId) !== Number(book.version.id)) fail('Reload the assigned edition before asking.', 409);
  let answer;
  try { answer = await answerFromHandbook({ handbook: book, question: input.question, history: input.history || [] }); return answer; }
  finally { if (!book.metadata?.beta) await recordDocumentQuestion({ agencyId, userId, documentKey: row.document_key, versionId: book.version.id, question: input.question, status: answer?.status || 'error', surface: row.purpose === 'practice' ? 'on-demand' : row.purpose === 'onboarding' ? 'onboarding' : 'assigned-training' }); }
}
export async function heartbeatGuideLearning(agencyId, userId, id, raw) {
  const input = validateTrainingHeartbeat(raw);
  const { row, context } = await ownedLearning(agencyId, userId, id);
  if (row.purpose === 'practice') return { tracking: false, paid: false, creditedSeconds: 0 };
  if (row.status === 'completed') return { tracking: false, paid: true, creditedSeconds: 0 };
  // The existing onboarding ledger is the sole payroll source while onboarding.
  // Its user-wide lease also prevents simultaneous portal/guide tabs double paying.
  if (context.user.status === 'ONBOARDING') {
    await assertOpenLearning(pool, context.user, row);
    return { ...await recordOnboardingActivity(userId, input), paid: true, onboardingTime: true };
  }
  return transaction(userId, async (db, user) => {
    const current = await ownedLearning(agencyId, userId, id, db);
    await assertOpenLearning(db, user, current.row);
    await db.execute('INSERT IGNORE INTO company_document_learning_activity (user_id) VALUES (?)', [userId]);
    const [[activity]] = await db.execute('SELECT *, UTC_TIMESTAMP(3) AS server_now FROM company_document_learning_activity WHERE user_id = ? FOR UPDATE', [userId]);
    if (activity.session_id === input.sessionId && input.sequence <= activity.sequence_number) return { tracking: !!activity.active, creditedSeconds: 0, paid: true };
    if (activity.session_id !== input.sessionId && !input.active && activity.active && new Date(activity.server_now) - new Date(activity.seen_at) < 45000) return { tracking: false, creditedSeconds: 0, paid: true };
    const seconds = Number(activity.learning_id) === Number(id) ? trainingCreditSeconds(activity, input, activity.server_now) : 0;
    await db.execute('UPDATE company_document_learning_activity SET learning_id = ?, session_id = ?, sequence_number = ?, active = ?, seen_at = UTC_TIMESTAMP(3) WHERE user_id = ?', [id, input.sessionId, input.sequence, input.active, userId]);
    if (seconds) {
      const end = Math.floor(new Date(activity.server_now).getTime() / 1000) * 1000;
      let start = end - seconds * 1000;
      while (start < end) {
        const date = new Date(start).toISOString().slice(0, 10);
        const segmentEnd = Math.min(end, Date.parse(date + 'T00:00:00.000Z') + 86400000);
        await db.execute(`INSERT INTO company_document_learning_time (learning_id, work_date, seconds, payroll_claim_ids_json) VALUES (?, ?, ?, JSON_ARRAY())
          ON DUPLICATE KEY UPDATE seconds = seconds + VALUES(seconds)`, [id, date, Math.round((segmentEnd - start) / 1000)]);
        start = segmentEnd;
      }
    }
    return { tracking: input.active, creditedSeconds: seconds, paid: true, onboardingTime: false };
  });
}
export async function submitGuideTime(agencyId, userId, id) {
  return transaction(userId, async (db, user) => {
    const { row, definition } = await ownedLearning(agencyId, userId, id, db);
    if (row.purpose === 'practice') fail('Optional on-demand review is on your own time; it does not create a pay claim.', 403);
    if (user.status === 'ONBOARDING') return { onboardingTime: true, message: 'Included in your onboarding time; submitted with your onboarding package.', claimIds: [] };
    if (!activeEmployee(user)) fail('Paid training submissions are unavailable for this account.', 403);
    const [days] = await db.execute('SELECT * FROM company_document_learning_time WHERE learning_id = ? FOR UPDATE', [id]);
    const claims = [];
    for (const day of days) {
      const seconds = Number(day.seconds) - Number(day.submitted_seconds);
      if (seconds <= 0) continue;
      const payload = { source: 'company_document_learning', learningId: Number(id), documentKey: row.document_key, documentVersionId: row.version_id,
        courseRevision: row.course_revision, categoryLabel: 'Assigned guide training', meetingType: 'Training', title: definition.title,
        totalMinutes: seconds / 60, durationMinutes: seconds / 60, actualSeconds: seconds,
        notes: 'Recorded active assigned training time, including reading, questions and quiz retries. UTC work date. Completion is not a prerequisite for recording work.' };
      const [claim] = await db.execute(`INSERT INTO payroll_time_claims (agency_id, user_id, submitted_by_user_id, status, claim_type, claim_date, payload_json)
        VALUES (?, ?, ?, 'submitted', 'meeting_training', ?, ?)`, [agencyId, userId, userId, day.work_date, JSON.stringify(payload)]);
      await db.execute('UPDATE company_document_learning_time SET submitted_seconds = seconds, payroll_claim_ids_json = ? WHERE learning_id = ? AND work_date = ?', [JSON.stringify([...json(day.payroll_claim_ids_json, []), claim.insertId]), id, day.work_date]);
      claims.push(claim.insertId);
    }
    return { claimIds: claims, message: claims.length ? 'Recorded time submitted for payroll review.' : 'All recorded time has already been submitted, or no time has been recorded yet.' };
  });
}
export async function onboardingGuideSteps(user, agencyId, db = pool, { closed = false } = {}) {
  const [[agency]] = await db.execute('SELECT id, name, slug FROM agencies WHERE id = ?', [agencyId]);
  if (!agency) return [];
  const context = await learningContext(agencyId, user.id, db);
  const [rows] = await db.execute("SELECT id, document_key, status, definition_json FROM company_document_learning WHERE agency_id = ? AND user_id = ? AND purpose = 'onboarding'", [agencyId, user.id]);
  const keys = closed ? [...new Set(rows.map(r => r.document_key))] : context.requiredKeys;
  return Promise.all(keys.map(async key => {
    const record = rows.find(row => row.document_key === key);
    const title = json(record?.definition_json).title || (await registered(agency, key, db)).title;
    return { key: `guide-training-${key}`, kind: 'guide-training', title, documentKey: key, required: true,
      complete: rows.some(row => row.document_key === key && row.status === 'completed'), learningId: record?.id || null };
  }));
}
export async function assertOnboardingGuideTraining(userId, agencyId, db = pool) {
  const [[user]] = await db.execute('SELECT * FROM users WHERE id = ?', [userId]);
  if (!user) fail('Employee not found.', 404);
  const steps = await onboardingGuideSteps(user, agencyId, db);
  if (steps.some(s => !s.complete)) fail('Complete the required guide reading and reflection questions before submitting onboarding.');
}
