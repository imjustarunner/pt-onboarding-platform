import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = (relative) => JSON.parse(readFileSync(new URL(relative, import.meta.url), 'utf8'));
const source = read('./pilot/source-export.unchanged.json');
const pilot = read('./pilot/mandated-reporting-sop-itsco.v1.0.0.json');
const example = read('./examples/learning-workspace-orientation.v1.0.0.json');
const digest = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
let checks = 0;
function check(label, run) {
  run(); checks += 1; process.stdout.write(`PASS ${label}\n`);
}

check('Pilot stable identity and tenant match the supplied source', () => {
  assert.equal(pilot.target.documentKey, source.documentKey);
  assert.equal(pilot.target.tenant, source.tenantExampleUsed);
  assert.equal(pilot.release.existingTrainingKey, source.documentKey);
});
check('Every source section and the full original definition are unchanged', () => {
  assert.deepEqual(pilot.book.sections, source.book.sections);
  assert.deepEqual(pilot.definition, source.definition);
});
check('All 13 exact HTML section hashes match the supplied source', () => {
  assert.equal(pilot.book.sections.length, 13);
  for (const section of pilot.book.sections) assert.equal(digest(section.body_html), section.section_hash, section.slug);
});
check('The presentation covers each required section and every existing question exactly once', () => {
  const blocks = pilot.presentation.lessons.flatMap((lesson) => lesson.blocks);
  for (const slug of pilot.definition.requiredSections) {
    assert.equal(blocks.filter((block) => block.type === 'source_section' && block.sourceSlug === slug).length, 1, slug);
  }
  for (const question of pilot.definition.questions) {
    assert.equal(blocks.filter((block) => block.type === 'reflection' && block.questionId === question.id).length, 1, question.id);
    assert(pilot.book.sections.some((section) => section.slug === question.sourceSlug));
  }
  assert.equal(pilot.definition.requiredSections.length, 12);
  assert.equal(pilot.definition.questions.length, 10);
});
check('Completion stays reflection with no new acknowledgment or active-enrollment migration', () => {
  assert.equal(pilot.completion.mode, 'reflection');
  assert.equal(pilot.completion.requireAllReading, true);
  assert.equal(pilot.completion.requireAllResponses, true);
  assert.equal(pilot.completion.acknowledgment, null);
  assert.equal(pilot.release.inProgressPolicy, 'preserve_pinned');
  assert(!pilot.definition.requiredSections.includes('references-and-changes'));
});
check('The next-course example is explicitly proposed and has valid section hashes', () => {
  assert.equal(example.source.approvalStatus, 'proposed');
  assert.equal(example.release.kind, 'new_training');
  assert.equal(example.definition.questions.length, 3);
  for (const section of example.book.sections) assert.equal(digest(section.body_html), section.section_hash, section.slug);
  for (const question of example.definition.questions) {
    assert(example.book.sections.some((section) => section.slug === question.sourceSlug));
    assert(question.correctAnswer >= 0 && question.correctAnswer < question.options.length);
  }
});
process.stdout.write(`${checks} content fidelity checks passed.\n`);
