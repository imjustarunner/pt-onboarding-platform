import { createHash } from 'node:crypto';

export const PACKAGE_SCHEMA_VERSION = 'plotline.training-package/1.1';
export const PACKAGE_SCHEMA_FILES = Object.freeze({
  'plotline.training-package/1.0': 'schema.json',
  'plotline.training-package/1.1': 'schema.v1.1.json'
});
export const SUPPORTED_PACKAGE_SCHEMA_VERSIONS = Object.freeze(Object.keys(PACKAGE_SCHEMA_FILES));
export const PACKAGE_MAX_BYTES = 2_000_000;
const V10_BLOCKS = Object.freeze(['source_section', 'reflection', 'text', 'callout', 'image', 'video', 'slides']);
export const SUPPORTED_PACKAGE_BLOCKS = Object.freeze([...V10_BLOCKS, 'decision_explorer']);
export const PACKAGE_BLOCKS_BY_SCHEMA_VERSION = Object.freeze({
  'plotline.training-package/1.0': V10_BLOCKS,
  'plotline.training-package/1.1': SUPPORTED_PACKAGE_BLOCKS
});
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status, code: 'TRAINING_PACKAGE_INVALID' }); };
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const str = (v, label, max = 2000) => { if (typeof v !== 'string' || !v.trim() || v.length > max) fail(`${label} must contain 1–${max} characters.`); return v; };
const plainText = (v, label, max) => { str(v, label, max); if (/[<>]/.test(v)) fail(`${label} must be plain text without HTML markup.`); return v; };
const id = (v, label) => { if (typeof v !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(v)) fail(`${label} must be a stable lowercase identifier.`); return v; };
const fields = (v, allowed, label) => { if (!plain(v)) fail(`${label} must be an object.`); for (const k of Object.keys(v)) if (!allowed.includes(k)) fail(`${label}.${k} is not supported by this package version.`); };
const list = (v, label, min, max) => { if (!Array.isArray(v) || v.length < min || v.length > max) fail(`${label} must contain ${min}–${max} items.`); return v; };
const unique = (values, label) => { if (new Set(values).size !== values.length) fail(`${label} contains duplicate identities.`); };
function serializable(value, depth = 0) {
  if (depth > 30) fail('The package is nested too deeply.');
  if (value === null || ['string', 'boolean'].includes(typeof value)) return;
  if (typeof value === 'number') { if (!Number.isFinite(value)) fail('Numbers must be finite.'); return; }
  if (Array.isArray(value)) { value.forEach(v => serializable(v, depth + 1)); return; }
  if (!plain(value)) fail('The package must contain only JSON data.');
  for (const [k, v] of Object.entries(value)) {
    if (['__proto__', 'prototype', 'constructor'].includes(k)) fail('Reserved object keys are not permitted.');
    serializable(v, depth + 1);
  }
}
export function canonicalJSON(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (plain(value)) return `{${Object.keys(value).filter(k => value[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canonicalJSON(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
export const packageHash = value => createHash('sha256').update(canonicalJSON(value)).digest('hex');
export const sourceHash = value => createHash('sha256').update(value).digest('hex');
export function safePackageUrl(value, { links = false } = {}) {
  if (typeof value !== 'string' || !value || value.length > 2000 || /[\u0000-\u0020\u007f\\]/.test(value) || /%5c/i.test(value)) return false;
  if (/^\/(?!\/)/.test(value) || (links && /^#[a-zA-Z0-9_-]+$/.test(value))) return true;
  try { const url = new URL(value); return !url.username && !url.password && (url.protocol === 'https:' || (links && ['http:', 'mailto:', 'tel:'].includes(url.protocol))); } catch { return false; }
}
function decodeEntities(value) {
  return value.replace(/&#(?:x([0-9a-f]+)|(\d+));?/gi, (_, hex, dec) => {
    const n = Number.parseInt(hex || dec, hex ? 16 : 10); return n <= 0x10ffff ? String.fromCodePoint(n) : '\uFFFD';
  }).replace(/&(amp|quot|apos|lt|gt|colon|tab|newline);/gi, (_, name) => ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', colon: ':', tab: '\t', newline: '\n' })[name.toLowerCase()]);
}
// A deliberately small, fail-closed HTML language. No scripts, styles, media,
// event attributes, comments, SVG/MathML, or malformed/unquoted attributes.
// We reject instead of rewriting approved source wording. The Vue renderer
// still uses DOMPurify as a second layer; imported HTML is never executed.
export function validateSourceHtml(html) {
  str(html, 'Section HTML', 150000);
  const tags = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'u', 's', 'blockquote', 'br', 'hr', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span', 'div', 'section', 'code', 'pre', 'dl', 'dt', 'dd', 'figcaption', 'mark']);
  const stack = [];
  let cursor = 0;
  for (const match of html.matchAll(/<[^>]*>/g)) {
    if (/[<>]/.test(html.slice(cursor, match.index))) fail('Encode literal angle brackets in source text.');
    const token = match[0].match(/^<(\/?)([a-z][a-z0-9]*)(\s[^<>]*)?(\/?)>$/i);
    if (!token || !tags.has(token[2].toLowerCase())) fail('Source HTML contains an unsupported or unsafe element.');
    const [, close, rawTag, rawAttrs = '', self] = token, tag = rawTag.toLowerCase(), isVoid = ['br', 'hr'].includes(tag);
    if (close) { if (rawAttrs.trim() || self || isVoid || stack.pop() !== tag) fail('Source HTML has mismatched closing tags.'); }
    else {
      const allowed = tag === 'a' ? ['href', 'title'] : tag === 'ol' ? ['start'] : ['th', 'td'].includes(tag) ? ['colspan', 'rowspan'] : [];
      let attrs = rawAttrs.trim(), used = new Set();
      if (self && !isVoid) fail('Only br and hr may be self-closing.');
      while (attrs) {
        const a = attrs.match(/^([a-z][a-z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')(?:\s+|$)/i);
        if (!a) fail('Source HTML attributes must be quoted and well formed.');
        const key = a[1].toLowerCase(), value = decodeEntities(a[2] ?? a[3]);
        if (!allowed.includes(key) || used.has(key)) fail(`Source HTML attribute ${key} is not supported.`);
        used.add(key);
        if (key === 'href' && !safePackageUrl(value, { links: true })) fail('Source HTML links must use a safe URL.');
        if (['start', 'colspan', 'rowspan'].includes(key) && !/^\d{1,3}$/.test(value)) fail('Table/list attributes must be positive integers.');
        attrs = attrs.slice(a[0].length).trim();
      }
      if (!isVoid) stack.push(tag);
    }
    cursor = match.index + match[0].length;
  }
  if (stack.length || /[<>]/.test(html.slice(cursor))) fail('Source HTML must be balanced and encode angle brackets in text.');
  return html;
}
export function comparePackageVersions(a, b) {
  const valid = v => typeof v === 'string' && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v) && v.length < 32;
  if (!valid(a) || !valid(b)) fail('Package versions must use major.minor.patch without prerelease labels.');
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  if ([...x, ...y].some(n => !Number.isSafeInteger(n))) fail('Package version components must be safe integers.');
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}
function validateDefinition(def, book) {
  fields(def, ['documentKey', 'tenants', 'onboardingAudience', 'onboardingTenants', 'title', 'description', 'requiredSections', 'questions', 'passingScore', 'sectionHashes', 'lessonPresentation'], 'definition');
  const sections = new Map(book.sections.map(s => [s.slug, s]));
  list(def.requiredSections, 'Required sections', 1, 100).forEach(slug => { if (!sections.has(slug)) fail('A required section is missing from the book.'); });
  unique(def.requiredSections, 'Required sections');
  list(def.questions, 'Reflection questions', 3, 12);
  const qids = [];
  for (const q of def.questions) {
    fields(q, ['id', 'prompt', 'options', 'correctAnswer', 'explanation', 'sourceSlug', 'choiceExplanations'], 'question');
    id(q.id, 'Question ID'); qids.push(q.id); str(q.prompt, 'Question prompt', 1500);
    list(q.options, 'Question options', 2, 6).forEach(o => str(o, 'Answer choice', 1200));
    if (!Number.isInteger(q.correctAnswer) || q.correctAnswer < 0 || q.correctAnswer >= q.options.length) fail('A question answer index is invalid.');
    if (!sections.has(q.sourceSlug)) fail('Every reflection must reference an included source section.');
    str(q.explanation, 'Question explanation', 3000);
    if (q.choiceExplanations != null) { list(q.choiceExplanations, 'Choice explanations', q.options.length, q.options.length).forEach(t => { if (typeof t !== 'string' || t.length > 3000) fail('Invalid choice explanation.'); }); }
  }
  unique(qids, 'Questions');
  const expectedHashes = Object.fromEntries([...new Set([...def.requiredSections, ...def.questions.map(q => q.sourceSlug)])].map(slug => [slug, sourceHash(sections.get(slug).body_html)]));
  if (!plain(def.sectionHashes) || Object.keys(expectedHashes).some(slug => def.sectionHashes[slug] !== expectedHashes[slug])) fail('Section hashes must cover every required and question source section and match the included wording.');
  if (Object.entries(def.sectionHashes).some(([slug, hash]) => !sections.has(slug) || hash !== sourceHash(sections.get(slug).body_html))) fail('All supplied source hashes must match an included section.');
  if (def.lessonPresentation != null) {
    if (!plain(def.lessonPresentation)) fail('Legacy lessonPresentation must be an object.');
    for (const [slug, item] of Object.entries(def.lessonPresentation)) {
      if (!sections.has(slug)) fail('Lesson presentation references an unknown source section.');
      fields(item, ['title', 'imageUrl', 'imageAlt', 'facts'], 'lessonPresentation');
      if (item.title != null && (typeof item.title !== 'string' || item.title.length > 250)) fail('Invalid lesson title.');
      if (item.imageUrl && !safePackageUrl(item.imageUrl)) fail('Legacy lesson images require a safe URL.');
      if (item.imageUrl && (typeof item.imageAlt !== 'string' || !item.imageAlt.trim() || item.imageAlt.length > 500)) fail('Lesson images require alternative text.');
      if (item.facts != null) list(item.facts, 'Supplemental lesson facts', 0, 50).forEach(t => str(t, 'Supplemental fact', 5000));
    }
  }
  return { sections, qids };
}
function validateBlocks(p, sections, qids) {
  fields(p.presentation, ['lessons'], 'presentation');
  const lessons = list(p.presentation.lessons, 'Lessons', 1, 100), seenBlocks = [], presentedSources = [], presentedQuestions = [];
  unique(lessons.map(l => id(l.id, 'Lesson ID')), 'Lessons');
  for (const lesson of lessons) {
    fields(lesson, ['id', 'title', 'sectionSlugs', 'blocks'], 'lesson'); str(lesson.title, 'Lesson title', 250);
    list(lesson.sectionSlugs, 'Lesson sections', 0, 100).forEach(slug => { if (!sections.has(slug)) fail('A lesson references a missing section.'); });
    unique(lesson.sectionSlugs, 'Lesson sections');
    for (const b of list(lesson.blocks, 'Lesson blocks', 1, 200)) {
      if (!plain(b) || !PACKAGE_BLOCKS_BY_SCHEMA_VERSION[p.schemaVersion].includes(b.type)) fail(`This block requires a shared component not supported by ${p.schemaVersion}.`);
      seenBlocks.push(id(b.id, 'Block ID'));
      const base = ['id', 'type', 'provenance'];
      if (b.type === 'source_section') { fields(b, [...base, 'sourceSlug'], 'source_section'); if (!sections.has(b.sourceSlug) || !lesson.sectionSlugs.includes(b.sourceSlug)) fail('A source block must belong to its lesson.'); presentedSources.push(b.sourceSlug); }
      else if (b.type === 'reflection') { fields(b, [...base, 'questionId'], 'reflection'); if (!qids.includes(b.questionId)) fail('A reflection block references a missing question.'); presentedQuestions.push(b.questionId); }
      else {
        if (b.provenance !== 'proposed') fail('Supplementary imported blocks must declare proposed provenance; approval is recorded by the app reviewer.');
        if (b.type === 'text' || b.type === 'callout') {
          fields(b, [...base, 'title', 'text', 'tone'], b.type); str(b.text, 'Block text', 10000);
          if (b.title != null) str(b.title, 'Block title', 250);
          if (b.tone != null && !['info', 'tip', 'important'].includes(b.tone)) fail('Unsupported callout tone.');
        } else if (b.type === 'image') {
          fields(b, [...base, 'url', 'alt', 'caption'], 'image'); if (!safePackageUrl(b.url)) fail('Image URL must be HTTPS or app-relative.'); str(b.alt, 'Image alternative', 500);
          if (b.caption != null) str(b.caption, 'Image caption', 1000);
        } else if (b.type === 'video') {
          fields(b, [...base, 'url', 'title', 'transcript', 'captionsUrl'], 'video'); if (!safePackageUrl(b.url)) fail('Video URL must be HTTPS or app-relative.'); str(b.title, 'Video title', 250);
          if (b.transcript != null) str(b.transcript, 'Video transcript', 50000);
          if (b.captionsUrl != null && !safePackageUrl(b.captionsUrl)) fail('Caption URL must be HTTPS or app-relative.');
          if (!b.transcript && !b.captionsUrl) fail('Imported video requires a transcript or caption reference.');
        } else if (b.type === 'slides') {
          fields(b, [...base, 'slides'], 'slides');
          for (const slide of list(b.slides, 'Slides', 1, 50)) {
            fields(slide, ['title', 'text', 'imageUrl', 'imageAlt'], 'slide'); str(slide.title, 'Slide title', 250); str(slide.text, 'Slide text', 5000);
            if (slide.imageUrl != null && (!safePackageUrl(slide.imageUrl) || typeof slide.imageAlt !== 'string' || !slide.imageAlt.trim())) fail('Slide images require a safe URL and alternative text.');
          }
        } else if (b.type === 'decision_explorer') {
          fields(b, [...base, 'title', 'context', 'prompt', 'options', 'takeaway'], 'decision_explorer');
          plainText(b.title, 'Decision title', 250); plainText(b.context, 'Decision context', 4000);
          plainText(b.prompt, 'Decision prompt', 1500); plainText(b.takeaway, 'Decision takeaway', 3000);
          const optionIds = [];
          for (const option of list(b.options, 'Decision options', 2, 4)) {
            fields(option, ['id', 'label', 'feedbackTitle', 'feedback', 'sourceSlug', 'feedbackTone'], 'decision option');
            optionIds.push(id(option.id, 'Decision option ID'));
            plainText(option.label, 'Decision option label', 1200); plainText(option.feedbackTitle, 'Decision feedback title', 250);
            plainText(option.feedback, 'Decision feedback', 3000);
            if (!sections.has(option.sourceSlug)) fail('Every decision option must reference an included source section.');
            if (!['affirm', 'redirect'].includes(option.feedbackTone)) fail('Decision feedback tone must be affirm or redirect.');
          }
          unique(optionIds, 'Decision options');
        }
      }
    }
  }
  unique(seenBlocks, 'Blocks'); unique(presentedSources, 'Presented sources'); unique(presentedQuestions, 'Presented reflections');
  if (p.definition.requiredSections.some(s => !presentedSources.includes(s)) || qids.some(q => !presentedQuestions.includes(q))) fail('The lesson player must expose all required source sections and reflection questions.');
}
export function validateTrainingPackage(input) {
  serializable(input);
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > PACKAGE_MAX_BYTES) fail('Training packages must be at most 2 MB.');
  fields(input, ['schemaVersion', 'packageId', 'packageVersion', 'target', 'metadata', 'source', 'book', 'definition', 'presentation', 'resources', 'completion', 'release'], 'package');
  const p = structuredClone(input);
  if (!SUPPORTED_PACKAGE_SCHEMA_VERSIONS.includes(p.schemaVersion)) fail('Unsupported training package schema version.');
  id(p.packageId, 'Package ID'); comparePackageVersions(p.packageVersion, '0.0.0');
  fields(p.target, ['engine', 'documentKey', 'tenant'], 'target');
  if (p.target.engine !== 'guide_learning') fail('This importer supports Guide Learning only. Graded Block LMS courses must use the existing Course Builder.');
  id(p.target.documentKey, 'Document key'); id(p.target.tenant, 'Tenant');
  fields(p.metadata, ['title', 'description', 'audience', 'objectives', 'estimatedMinutes', 'tags'], 'metadata');
  str(p.metadata.title, 'Title', 250); str(p.metadata.description, 'Description', 1500);
  for (const field of ['audience', 'objectives', 'tags']) list(p.metadata[field], field, field === 'tags' ? 0 : 1, 30).forEach(v => str(v, field, 1000));
  if (!Number.isInteger(p.metadata.estimatedMinutes) || p.metadata.estimatedMinutes < 1 || p.metadata.estimatedMinutes > 480) fail('Estimated duration must be 1–480 minutes.');
  fields(p.source, ['label', 'exportCommit', 'approvalStatus', 'notes'], 'source'); str(p.source.label, 'Source label', 500);
  if (!['source-preserved', 'proposed'].includes(p.source.approvalStatus)) fail('Source approval status must be source-preserved or proposed.');
  if (p.source.exportCommit != null && !/^[a-f0-9]{40}$/.test(p.source.exportCommit)) fail('Export commit must be a full Git SHA when provided.');
  list(p.source.notes, 'Source notes', 0, 40).forEach(s => str(s, 'Source note', 3000));
  fields(p.book, ['metadata', 'sections', 'version'], 'book');
  if (!plain(p.book.metadata)) fail('Book metadata is required.');
  list(p.book.sections, 'Book sections', 1, 100);
  for (const s of p.book.sections) { id(s.slug, 'Section slug'); str(s.title, 'Section title', 250); if (s.content_status !== 'ready') fail('Only ready source sections may be imported.'); validateSourceHtml(s.body_html); }
  unique(p.book.sections.map(s => s.slug), 'Book sections');
  if (!plain(p.definition)) fail('An existing Guide Learning definition is required.');
  if (p.definition.documentKey && p.definition.documentKey !== p.target.documentKey) fail('Definition and target identities must agree.');
  const { sections, qids } = validateDefinition(p.definition, p.book);
  validateBlocks(p, sections, qids);
  list(p.resources, 'Resources', 0, 100);
  unique(p.resources.map(r => id(r.id, 'Resource ID')), 'Resources');
  for (const r of p.resources) { fields(r, ['id', 'title', 'url', 'kind'], 'resource'); str(r.title, 'Resource title', 250); if (!['link', 'pdf', 'download'].includes(r.kind) || !safePackageUrl(r.url, { links: true })) fail('Resources require a supported kind and safe URL.'); }
  fields(p.completion, ['mode', 'requireAllReading', 'requireAllResponses', 'acknowledgment'], 'completion');
  if (p.completion.mode !== 'reflection' || p.completion.requireAllReading !== true || p.completion.requireAllResponses !== true || p.completion.acknowledgment !== null) fail('Guide package v1 requires reading and all reflections, has no pass/fail score, and cannot add acknowledgments.');
  fields(p.release, ['kind', 'existingTrainingKey', 'inProgressPolicy', 'changeSummary'], 'release');
  if (!['new_training', 'new_version'].includes(p.release.kind) || p.release.inProgressPolicy !== 'preserve_pinned') fail('Use new_training/new_version with preserve_pinned; active learner migration is not supported.');
  str(p.release.changeSummary, 'Change summary', 3000);
  if (p.release.kind === 'new_version' && p.release.existingTrainingKey !== p.target.documentKey) fail('A new version must name the existing document key.');
  if (p.release.kind === 'new_training' && p.release.existingTrainingKey != null) fail('A new training must not claim an existing identity.');
  return p;
}
export function packageSourceMatches(p, baseline) {
  if (!baseline?.book || !baseline?.definition) return false;
  const sourceShape = book => book.sections.map(s => ({ slug: s.slug, title: s.title, body_html: s.body_html, content_status: s.content_status }));
  const questionShape = def => def.questions.map(q => ({ id: q.id, prompt: q.prompt, options: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation, sourceSlug: q.sourceSlug, ...(q.choiceExplanations ? { choiceExplanations: q.choiceExplanations } : {}) }));
  return canonicalJSON(sourceShape(baseline.book)) === canonicalJSON(sourceShape(p.book)) && canonicalJSON(baseline.definition.requiredSections) === canonicalJSON(p.definition.requiredSections) && canonicalJSON(questionShape(baseline.definition)) === canonicalJSON(questionShape(p.definition));
}
export function assertPackagePublicationContext(p, { tenant, baseline = null, currentPackage = null, knownKey = false }) {
  if (p.target.tenant !== tenant) fail('This package belongs to a different company brand.', 403);
  if (p.release.kind === 'new_training' && (knownKey || currentPackage)) fail('This training key already exists. Import a new version instead.', 409);
  if (p.release.kind === 'new_version' && !knownKey && !currentPackage) fail('The existing training could not be found.', 409);
  if (currentPackage && (currentPackage.packageId !== p.packageId || comparePackageVersions(p.packageVersion, currentPackage.packageVersion) <= 0)) fail('Keep the package identity and increment its version.', 409);
  if (p.release.kind === 'new_version') {
    if (!baseline?.book || !baseline?.definition) fail('The current approved source must be available before importing an update.', 409);
    const changed = !packageSourceMatches(p, baseline);
    if (changed && (p.source.approvalStatus === 'source-preserved' || knownKey)) fail('This update changes approved source text, required reading, or existing questions. A source-preserved package cannot change that material. For an existing company guide, publish/review the source through its current document workflow first; package-created courses may stage proposed revisions for explicit content review.', 409);
    return { sourceChanged: changed };
  }
  return { sourceChanged: p.release.kind === 'new_training' };
}
export function packageDefinition(p, hash = packageHash(p)) {
  return { ...p.definition, title: p.metadata.title, description: p.metadata.description, presentation: p.presentation, objectives: p.metadata.objectives, estimatedMinutes: p.metadata.estimatedMinutes, resources: p.resources, completionMode: 'reflection', packageRef: { packageId: p.packageId, packageVersion: p.packageVersion, packageHash: hash, schemaVersion: p.schemaVersion }, packageSource: { label: p.source.label, approvalStatus: p.source.approvalStatus } };
}
export function packageBook(p) {
  // Export IDs have no meaning in another database. Version 0 is a snapshot,
  // differentiated from a source beta by packageRef and packageBook on enrollment.
  return { metadata: p.book.metadata, sections: p.book.sections, version: { id: 0, version_number: 0, packageVersion: p.packageVersion, importedPackage: true } };
}
export function validateCheckpoint(input, definition, revision) {
  fields(input, ['slideId', 'expectedCourseRevision'], 'checkpoint');
  if (input.expectedCourseRevision !== revision) fail('This course edition changed. Reload before saving your place.', 409);
  const value = str(input.slideId, 'Slide identity', 180);
  const questions = definition.questions.map(q => q.id), sections = new Set((definition.packageBook?.sections || definition.betaBook?.sections || []).map(s => s.slug));
  for (const s of definition.requiredSections) sections.add(s);
  const sectionMatch = value.match(/^([a-z0-9-]+):(\d{1,3})$/);
  const blocks = (definition.presentation?.lessons || []).flatMap(l => l.blocks || []).map(b => `block:${b.id}`);
  if (value !== 'finish' && !questions.includes(value) && !blocks.includes(value) && !(sectionMatch && sections.has(sectionMatch[1]))) fail('This saved position does not belong to the assigned course.');
  return { slideId: value };
}

// Only fields rendered as media or resource URLs can resolve to bundle files.
export function packageMediaFields(definition = {}) {
  const fields = [];
  const add = (record, key, kind) => {
    if (typeof record?.[key] === 'string') fields.push({ record, key, kind });
  };
  for (const entry of Object.values(definition.lessonPresentation || {})) add(entry, 'imageUrl', 'image');
  for (const lesson of definition.presentation?.lessons || []) {
    for (const block of lesson.blocks || []) {
      if (block.type === 'image' || block.type === 'video') add(block, 'url', block.type);
      if (block.type === 'video') add(block, 'captionsUrl', 'captions');
      if (block.type === 'slides') for (const slide of block.slides) add(slide, 'imageUrl', 'image');
    }
  }
  for (const resource of definition.resources || []) add(resource, 'url', 'resource');
  return fields;
}

export const packageMedia = pkg => packageMediaFields({ ...pkg.definition, presentation: pkg.presentation, resources: pkg.resources });
export const isBundleReference = url => url.startsWith('/bundle-media/') || url.startsWith('/training-package-media/');
