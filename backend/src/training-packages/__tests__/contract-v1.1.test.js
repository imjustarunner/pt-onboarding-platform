import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  validateTrainingPackage, assertPackagePublicationContext, packageDefinition, packageBook,
  packageHash, validateCheckpoint, PACKAGE_SCHEMA_FILES, SUPPORTED_PACKAGE_SCHEMA_VERSIONS
} from '../contract.js';
import { decisionPackage } from './decision-fixture.js';

const fixture = name => JSON.parse(readFileSync(new URL(`../__fixtures__/${name}.json`, import.meta.url), 'utf8'));
const rejects = (fn, text) => assert.throws(fn, e => e.status >= 400 && (!text || e.message.includes(text)));
const block = p => p.presentation.lessons[0].blocks[0];

test('schema 1.0 stays valid and retains its original block vocabulary', () => {
  for (const name of ['pilot', 'example']) {
    const p = fixture(name);
    assert.deepEqual(validateTrainingPackage(p), p);
    const upgraded = structuredClone(p); upgraded.schemaVersion = 'plotline.training-package/1.1';
    assert.deepEqual(validateTrainingPackage(upgraded), upgraded);
  }
  const p = decisionPackage(); p.schemaVersion = 'plotline.training-package/1.0';
  rejects(() => validateTrainingPackage(p), 'not supported by plotline.training-package/1.0');
  const oldSchema = JSON.parse(readFileSync(new URL('../schema.json', import.meta.url), 'utf8'));
  assert.equal(oldSchema.properties.schemaVersion.const, 'plotline.training-package/1.0');
  assert.equal(oldSchema.$defs.block.oneOf.some(b => b.properties.type.const === 'decision_explorer'), false);
});

test('schema 1.1 selects its structural schema and preserves supplemental explorer data', () => {
  const p = decisionPackage(), before = structuredClone(p);
  assert.deepEqual(validateTrainingPackage(p), before);
  assert.deepEqual(p, before);
  assert.deepEqual(SUPPORTED_PACKAGE_SCHEMA_VERSIONS, ['plotline.training-package/1.0', 'plotline.training-package/1.1']);
  const schema = JSON.parse(readFileSync(new URL(`../${PACKAGE_SCHEMA_FILES[p.schemaVersion]}`, import.meta.url), 'utf8'));
  assert.equal(schema.properties.schemaVersion.const, p.schemaVersion);
  assert.equal(schema.$defs.block.oneOf.filter(b => b.properties.type.const === 'decision_explorer').length, 1);
  assert.deepEqual(packageDefinition(p).presentation.lessons[0].blocks[0], block(p));
  assert.equal(packageDefinition(p).packageRef.schemaVersion, p.schemaVersion);
});

test('decision options require source references, stable unique identities and supported feedback tones', () => {
  const mutations = [
    b => b.options[0].sourceSlug = 'missing-policy',
    b => delete b.options[0].sourceSlug,
    b => b.options[1].id = b.options[0].id,
    b => b.options[0].id = 'Unstable ID',
    b => b.options[0].feedbackTone = 'passed',
    b => b.options.pop(),
    b => b.options.push(...Array.from({ length: 3 }, (_, i) => ({ ...b.options[0], id: `extra-${i}` })))
  ];
  for (const mutate of mutations) {
    const p = decisionPackage(); mutate(block(p)); rejects(() => validateTrainingPackage(p));
  }
});

test('decision content is bounded plain text with proposed provenance and strict fields', () => {
  const mutations = [
    b => b.provenance = 'approved',
    b => b.context = '<script>run()</script>',
    b => b.options[0].feedback = '<strong>Policy</strong>',
    b => b.prompt = ' ',
    b => b.title = 'x'.repeat(251),
    b => b.context = 'x'.repeat(4001),
    b => b.takeaway = 'x'.repeat(3001),
    b => b.options[0].label = 'x'.repeat(1201),
    b => b.options[0].feedbackTitle = 'x'.repeat(251),
    b => b.options[0].feedback = 'x'.repeat(3001),
    b => b.required = true,
    b => b.correctAnswer = 0,
    b => b.options[0].score = 100
  ];
  for (const mutate of mutations) {
    const p = decisionPackage(); mutate(block(p)); rejects(() => validateTrainingPackage(p));
  }
});

test('decision exploration cannot replace source reading, reflections or pinned-edition rules', () => {
  const baseline = fixture('pilot'), p = decisionPackage();
  const context = { tenant: 'itsco', knownKey: true, baseline: { book: baseline.book, definition: baseline.definition }, currentPackage: baseline };
  assert.deepEqual(assertPackagePublicationContext(p, context), { sourceChanged: false });
  const def = packageDefinition(p);
  assert.deepEqual(def.requiredSections, baseline.definition.requiredSections);
  assert.deepEqual(def.questions, baseline.definition.questions);
  assert.equal(def.completionMode, 'reflection');
  assert.deepEqual(p.book, baseline.book);
  assert.equal(p.release.inProgressPolicy, 'preserve_pinned');
  for (const type of ['source_section', 'reflection']) {
    const changed = decisionPackage(), blocks = changed.presentation.lessons[0].blocks;
    blocks.splice(blocks.findIndex(b => b.type === type), 1);
    rejects(() => validateTrainingPackage(changed), 'all required');
  }
  const changed = decisionPackage(); changed.book.sections[0].body_html += '<p>Changed policy.</p>';
  rejects(() => assertPackagePublicationContext(changed, context), 'source-preserved');
});

test('decision resume stores only the known block identity and never accepts an activity score', () => {
  const p = decisionPackage(), def = { ...packageDefinition(p), packageBook: packageBook(p) }, before = structuredClone(def), revision = packageHash(p);
  const input = { slideId: 'block:first-response-explorer', expectedCourseRevision: revision };
  assert.deepEqual(validateCheckpoint(input, def, revision), { slideId: input.slideId });
  rejects(() => validateCheckpoint({ ...input, score: 100 }, def, revision), 'not supported');
  rejects(() => validateCheckpoint({ ...input, selectedOption: 'seek-help' }, def, revision), 'not supported');
  rejects(() => validateCheckpoint({ ...input, expectedCourseRevision: 'previous-revision' }, def, revision), 'edition changed');
  assert.deepEqual(def, before);
});
