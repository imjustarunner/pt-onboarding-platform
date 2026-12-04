import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const source = read('./source-export.unchanged.json');
const course = read('./crisis-response-guide-itsco.v1.0.0.json');
const provenance = read('./content-provenance.json');
const blocks = course.presentation.lessons.flatMap((lesson) => lesson.blocks);
const sections = new Set(source.book.sections.map((section) => section.slug));
const hash = (value) => createHash('sha256').update(value).digest('hex');
const results = [];
function check(name, run) {
  try { run(); results.push({ name, passed: true }); process.stdout.write(`PASS ${name}\n`); }
  catch (error) { results.push({ name, passed: false, error: error.message }); process.stdout.write(`FAIL ${name}: ${error.message}\n`); }
}

check('Stable ITSCO crisis identity and source snapshot are preserved', () => {
  assert.equal(course.schemaVersion, 'plotline.training-package/1.1');
  assert.equal(course.target.engine, 'guide_learning');
  assert.equal(course.target.documentKey, source.documentKey);
  assert.equal(course.target.tenant, source.tenantExampleUsed);
  assert.equal(course.release.existingTrainingKey, source.documentKey);
  assert.equal(hash(readFileSync(new URL('./source-export.unchanged.json', import.meta.url))), provenance.sourceExportSha256);
});
check('All original section objects, metadata and the complete definition are unchanged', () => {
  assert.deepEqual(course.book.sections, source.book.sections);
  assert.deepEqual(course.book.metadata, source.metadata);
  assert.deepEqual(course.definition, source.definition);
});
check('All 20 exact source HTML section hashes match', () => {
  assert.equal(course.book.sections.length, 20);
  for (const section of course.book.sections) assert.equal(hash(section.body_html), section.section_hash, section.slug);
});
check('Every source section and original reflection is presented exactly once', () => {
  const sourceBlocks = blocks.filter((block) => block.type === 'source_section');
  const reflections = blocks.filter((block) => block.type === 'reflection');
  assert.equal(sourceBlocks.length, 20); assert.equal(reflections.length, 8);
  for (const slug of sections) assert.equal(sourceBlocks.filter((block) => block.sourceSlug === slug).length, 1, slug);
  for (const question of source.definition.questions) assert.equal(reflections.filter((block) => block.questionId === question.id).length, 1, question.id);
  assert.equal(new Set(blocks.map((block) => block.id)).size, blocks.length);
});
check('All four new decision explorations are optional proposed teaching with source-grounded feedback', () => {
  const explorers = blocks.filter((block) => block.type === 'decision_explorer');
  assert.equal(explorers.length, 4);
  for (const block of explorers) {
    assert.equal(block.provenance, 'proposed');
    assert(block.options.length >= 2 && block.options.length <= 4);
    assert.equal(new Set(block.options.map((option) => option.id)).size, block.options.length);
    for (const text of [block.title, block.context, block.prompt, block.takeaway]) assert(typeof text === 'string' && text.trim() && !/[<>]/.test(text));
    for (const option of block.options) {
      assert(sections.has(option.sourceSlug), `${block.id}: ${option.sourceSlug}`);
      assert(['affirm', 'redirect'].includes(option.feedbackTone));
      for (const text of [option.label, option.feedbackTitle, option.feedback]) assert(typeof text === 'string' && text.trim() && !/[<>]/.test(text));
    }
    assert(!course.definition.questions.some((question) => question.id === block.id));
    assert(!('required' in block)); assert(!('minimumScore' in block));
  }
});
check('The course opens with an exploration and includes accessible optional slides and illustration', () => {
  assert.equal(course.presentation.lessons[0].blocks[0].type, 'decision_explorer');
  const slides = blocks.filter((block) => block.type === 'slides');
  const images = blocks.filter((block) => block.type === 'image');
  assert.equal(slides.length, 1); assert.equal(slides[0].slides.length, 3);
  assert.equal(images.length, 1); assert(images[0].alt.trim());
  assert.equal(images[0].url, '/assets/plotline/learning/crisis-support-illustration-v1.png');
  assert.equal(slides[0].provenance, 'proposed'); assert.equal(images[0].provenance, 'proposed');
  for (const slide of slides[0].slides) assert(slide.title.trim() && slide.text.trim());
});
check('Completion retains 11 required sources and eight reflections without adding a scored gate or acknowledgment', () => {
  assert.equal(course.definition.requiredSections.length, 11);
  assert.equal(course.definition.questions.length, 8);
  assert.equal(course.book.sections.filter((section) => !source.definition.requiredSections.includes(section.slug)).length, 9);
  assert.deepEqual(course.completion, { mode: 'reflection', requireAllReading: true, requireAllResponses: true, acknowledgment: null });
  assert.equal(course.release.kind, 'new_version');
  assert.equal(course.release.inProgressPolicy, 'preserve_pinned');
});
check('Every supplied external reference remains available without a new fabricated resource', () => {
  for (const resource of source.metadata.references) assert(course.resources.some((candidate) => candidate.id === resource.id && candidate.url === resource.url && candidate.title === resource.title));
  for (const resource of course.resources) {
    assert(source.metadata.references.some((candidate) => candidate.url === resource.url) || source.book.sections.some((section) => section.body_html.includes(resource.url)));
  }
});

const report = { suite: 'Crisis course content fidelity', schemaVersion: course.schemaVersion, packageId: course.packageId, packageVersion: course.packageVersion, passed: results.filter((item) => item.passed).length, failed: results.filter((item) => !item.passed).length, tests: results };
const jsonIndex = process.argv.indexOf('--json');
if (jsonIndex >= 0) {
  const output = process.argv[jsonIndex + 1];
  if (!output) throw new Error('Provide an output path after --json.');
  const path = resolve(output); mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
}
process.stdout.write(`${report.passed} passed, ${report.failed} failed.\n`);
if (report.failed) process.exitCode = 1;
