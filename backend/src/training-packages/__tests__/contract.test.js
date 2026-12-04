import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateTrainingPackage, assertPackagePublicationContext, packageDefinition, packageBook, packageHash, sourceHash, validateSourceHtml, validateCheckpoint, safePackageUrl } from '../contract.js';
const fixture = name => JSON.parse(readFileSync(new URL(`../__fixtures__/${name}.json`, import.meta.url), 'utf8'));
const pilot = () => fixture('pilot');
const context = p => ({ tenant: 'itsco', knownKey: true, baseline: { book: p.book, definition: p.definition } });
const rejects = (fn, text) => assert.throws(fn, e => e.status >= 400 && (!text || e.message.includes(text)));

test('real pilot and next-course example validate without rewriting source or answer order', () => {
  for (const name of ['pilot', 'example']) { const p = fixture(name); assert.deepEqual(validateTrainingPackage(p), p); }
  const p = pilot(); assert.equal(p.definition.questions[0].correctAnswer, 1);
  assert.equal(packageDefinition(p).completionMode, 'reflection');
  assert.equal(packageBook(p).version.id, 0);
  assert.equal(packageBook(p).version.packageVersion, '1.0.0');
});
test('source-preserved update retains exact policy, reading requirements, questions and feedback', () => {
  const p = pilot(); assert.deepEqual(assertPackagePublicationContext(p, context(p)), { sourceChanged: false });
  for (const change of [q => q.book.sections[0].body_html += '<p>Unapproved requirement</p>', q => q.definition.requiredSections.pop(), q => q.definition.questions[0].options.reverse(), q => q.definition.questions[0].explanation = 'New answer']) {
    const changed = structuredClone(p); change(changed); rejects(() => assertPackagePublicationContext(changed, context(p)), 'source-preserved');
  }
});
test('proposed package-created course revision can be reviewed while existing official guide changes require its source workflow', () => {
  const p = pilot(), updated = structuredClone(p); updated.source.approvalStatus = 'proposed'; updated.packageVersion = '1.1.0'; updated.book.sections[0].body_html += '<p>Proposed teaching text.</p>';
  assert.equal(assertPackagePublicationContext(updated, { ...context(p), knownKey: false, currentPackage: p }).sourceChanged, true);
  rejects(() => assertPackagePublicationContext(updated, context(p)), 'current document workflow');
  assert.notEqual(updated.book.sections[0].body_html, p.book.sections[0].body_html);
});
test('company and identity checks prevent accidental duplicate or cross-tenant publication', () => {
  const p = pilot(); rejects(() => assertPackagePublicationContext(p, { ...context(p), tenant: 'nlu' }), 'different company');
  const fresh = fixture('example'); rejects(() => assertPackagePublicationContext(fresh, { tenant: 'itsco', knownKey: true }), 'already exists');
  rejects(() => assertPackagePublicationContext(p, { tenant: 'itsco', knownKey: false }), 'could not be found');
  rejects(() => assertPackagePublicationContext(p, { ...context(p), currentPackage: p }), 'increment');
  const next = structuredClone(p); next.packageVersion = '1.1.0'; assertPackagePublicationContext(next, { ...context(p), currentPackage: p });
});
test('unsupported migrations, scored assessment, acknowledgments, unknown blocks and versions fail closed', () => {
  for (const mutate of [p => p.schemaVersion = '999', p => p.release.inProgressPolicy = 'migrate_in_progress', p => p.completion.mode = 'graded', p => p.completion.acknowledgment = { required: true }, p => p.target.engine = 'block_lms', p => p.presentation.lessons[0].blocks[0].type = 'drag_drop', p => p.packageVersion = '1.0']) {
    const p = pilot(); mutate(p); rejects(() => validateTrainingPackage(p));
  }
});
test('every required source and reflection is presented, IDs are unique, source hashes cannot be omitted', () => {
  for (const mutate of [p => p.definition.sectionHashes = {}, p => p.presentation.lessons[0].blocks.shift(), p => p.presentation.lessons[0].blocks.splice(1, 1), p => p.presentation.lessons[0].blocks.push(p.presentation.lessons[0].blocks[0]), p => p.definition.questions[0].correctAnswer = 99, p => p.definition.questions[0].sourceSlug = 'unknown']) {
    const p = pilot(); mutate(p); rejects(() => validateTrainingPackage(p));
  }
});
test('strict safe source HTML accepts exact pilot but rejects executable and malformed markup', () => {
  pilot().book.sections.forEach(s => validateSourceHtml(s.body_html));
  for (const html of ['<script>alert(1)</script>', '<p onclick="run()">x</p>', '<a href="javascript:alert(1)">x</a>', '<a href="java&#x73;cript:alert(1)">x</a>', '<a href="&#106;avascript:run()">x</a>', '<svg><a href="https://x.test">x</a></svg>', '<iframe srcdoc="test"></iframe>', '<p style="background:url(javascript:x)">x</p>', '<a href=javascript:x>x</a>', '<p><b>x</p></b>', '<img src="x" onerror="alert(1)">', '<a href="//evil.test">x</a>', '<!-- parser confusion -->', '<a href="https://x.test" href="javascript:x">x</a>']) rejects(() => validateSourceHtml(html));
  assert.equal(safePackageUrl('javascript:run()'), false);
  assert.equal(safePackageUrl('//external.test/x'), false);
  assert.equal(safePackageUrl('https://user:pass@external.test/x'), false);
});
test('supplementary media requires explicit provenance and accessible alternatives', () => {
  const p = pilot(), blocks = p.presentation.lessons[0].blocks;
  blocks.push({ id: 'video-demo', type: 'video', url: '/uploads/demo.mp4', title: 'Demonstration', provenance: 'proposed' });
  rejects(() => validateTrainingPackage(p), 'transcript');
  blocks.at(-1).transcript = 'A proposed demonstration transcript.'; validateTrainingPackage(p);
  blocks.push({ id: 'image-demo', type: 'image', url: '/uploads/demo.png', provenance: 'proposed' }); rejects(() => validateTrainingPackage(p), 'alternative');
});
test('resume checkpoint accepts only assigned edition and known slide identities; does not mutate completion', () => {
  const p = pilot(), definition = { ...packageDefinition(p), packageBook: packageBook(p) }, revision = packageHash(p), before = structuredClone(definition);
  for (const slideId of ['safety-and-purpose:0', 'emergency', 'block:safety-and-purpose-source', 'finish']) assert.equal(validateCheckpoint({ slideId, expectedCourseRevision: revision }, definition, revision).slideId, slideId);
  rejects(() => validateCheckpoint({ slideId: 'other-course:0', expectedCourseRevision: revision }, definition, revision), 'does not belong');
  rejects(() => validateCheckpoint({ slideId: 'safety-and-purpose:1000', expectedCourseRevision: revision }, definition, revision));
  rejects(() => validateCheckpoint({ slideId: 'emergency', expectedCourseRevision: 'old' }, definition, revision), 'edition changed');
  assert.deepEqual(definition, before);
});
test('hashes are deterministic across object property order and protect source words', () => {
  assert.equal(packageHash({ a: 1, b: 2 }), packageHash({ b: 2, a: 1 }));
  assert.notEqual(sourceHash('<p>Approved</p>'), sourceHash('<p>changed</p>'));
  const p = pilot(); p.extra = {}; rejects(() => validateTrainingPackage(p), 'not supported');
  const polluted = JSON.parse('{"__proto__":{"admin":true}}'); rejects(() => validateTrainingPackage(polluted), 'Reserved');
});
