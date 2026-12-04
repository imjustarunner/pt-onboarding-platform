import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import Deck from '../GuideLessonDeck.vue';
import Media from '../TrainingMediaBlock.vue';
import { buildGuideSlides, firstUnfinishedSlide, sectionScreens } from '../../../utils/guideLessonSlides';

const question = { id: 'scope', prompt: 'A request is outside your role. What would you do?', options: ['Proceed immediately', 'Ask your supervisor'], sourceSlug: 'boundaries' };
const createLesson = () => ({
  id: 11, courseRevision: 'pinned-course-revision', status: 'in_progress', readSections: [], reflections: [], attempts: [],
  definition: { title: 'Professional practice · Read & check', requiredSections: ['boundaries'], questions: [{ ...question, options: [...question.options] }] },
  book: { sections: [{ slug: 'boundaries', title: 'Professional boundaries', body_html: '<p>Work within your role.</p><ul><li>Ask when unsure.</li><li>Use your guide.</li></ul><p>Required qualification: consultation does not change your role.</p>' }] }
});
const savedFeedback = (id = 'scope', selectedAnswer = 0) => ({ id, selectedAnswer, answer: 'Ask your supervisor', correctAnswer: 1, explanation: 'Resolve uncertainty before acting.', choiceExplanation: 'A request does not expand your role.', sourceSlug: 'boundaries' });
const longSource = '<p>' + 'First-page policy wording. '.repeat(32) + '</p><p>' + 'Second-page qualification. '.repeat(32) + '</p>';
let wrapper;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; });
function button(text, scope = wrapper) {
  const result = scope.findAll('button').find((item) => item.text().includes(text));
  if (!result) throw new Error(`Button not found: ${text}`);
  return result;
}
const continueButton = () => button('Continue', wrapper.get('.deck-navigation'));
const currentHeading = () => wrapper.get('.lesson-body > h3').text();
const stateLabel = () => wrapper.get('.stage-position').text();
const finishChapter = () => wrapper.findAll('.chapter-button').find((item) => item.text().includes('Finish & reflect'));
async function clickAndSettle(control) { await control.trigger('click'); await flushPromises(); }
function setup(input = createLesson(), overrides = {}) {
  let lesson = structuredClone(input);
  const update = async (next) => { lesson = structuredClone(next); await wrapper.setProps({ lesson }); };
  const persistReading = async (slug) => { await update({ ...lesson, readSections: [...new Set([...lesson.readSections, slug])] }); };
  const persistReflection = async (id, answer) => { await update({ ...lesson, reflections: [...lesson.reflections.filter((item) => item.id !== id), savedFeedback(id, answer)] }); };
  const saveReading = overrides.saveReading || vi.fn(persistReading);
  const revealReflection = overrides.revealReflection || vi.fn(persistReflection);
  const saveCheckpoint = overrides.saveCheckpoint || vi.fn(async () => ({}));
  wrapper = mount(Deck, { props: { lesson, saveReading, revealReflection, saveCheckpoint, busy: false } });
  return { saveReading, revealReflection, saveCheckpoint, update, persistReading, persistReflection, getLesson: () => lesson };
}

describe('Guide learning source and explicit completion', () => {
  it('starts a fresh authored course at its opening activity without marking progress', async () => {
    const lesson = createLesson();
    lesson.definition.presentation = { lessons: [{ id: 'one', title: 'Get ready', blocks: [
      { id: 'opening', type: 'text', text: 'Explore the opening situation.', provenance: 'proposed' },
      { id: 'policy', type: 'source_section', sourceSlug: 'boundaries' },
      { id: 'check', type: 'reflection', questionId: 'scope' }
    ] }] };
    const { saveReading, revealReflection } = setup(lesson);
    expect(wrapper.get('.media-text').text()).toContain('Explore the opening situation.');
    expect(wrapper.get('progress').attributes('value')).toBe('0');
    await clickAndSettle(continueButton());
    expect(currentHeading()).toBe('Professional boundaries');
    expect(saveReading).not.toHaveBeenCalled();
    expect(revealReflection).not.toHaveBeenCalled();
  });
  it('opens an untouched chapter at its authored activity while retaining required-progress fallback', async () => {
    const lesson = createLesson();
    lesson.definition.requiredSections.push('privacy');
    lesson.book.sections.push({ slug: 'privacy', title: 'Protect privacy', body_html: '<p>Use the authorized record.</p>' });
    lesson.definition.presentation = { lessons: [
      { id: 'one', title: 'Boundaries', blocks: [{ id: 'policy', type: 'source_section', sourceSlug: 'boundaries' }, { id: 'check', type: 'reflection', questionId: 'scope' }] },
      { id: 'two', title: 'Privacy practice', blocks: [{ id: 'opening', type: 'text', text: 'Explore the privacy situation.', provenance: 'proposed' }, { id: 'privacy-policy', type: 'source_section', sourceSlug: 'privacy' }] }
    ] };
    const { saveReading } = setup(lesson);
    await clickAndSettle(wrapper.findAll('.chapter-button').find(item => item.text().includes('Privacy practice')));
    expect(wrapper.get('.media-text').text()).toContain('Explore the privacy situation.');
    expect(saveReading).not.toHaveBeenCalled();
    const progressed = { ...lesson, readSections: ['boundaries'], reflections: [savedFeedback()] };
    expect(buildGuideSlides(progressed)[firstUnfinishedSlide(buildGuideSlides(progressed), progressed)].slug).toBe('privacy');
  });
  it('shows complete source wording immediately without artificial reveal clicks', () => {
    setup();
    expect(currentHeading()).toBe('Professional boundaries');
    for (const text of ['Work within your role.', 'Ask when unsure.', 'Use your guide.', 'Required qualification: consultation does not change your role.']) expect(wrapper.get('.lesson-prose').text()).toContain(text);
    expect(wrapper.text()).not.toContain('Reveal next point');
    expect(continueButton().attributes('disabled')).toBeUndefined();
    expect(wrapper.emitted('finish')).toBeUndefined();
  });
  it('retains source above a separately labeled supplemental explanation', () => {
    const lesson = createLesson();
    lesson.definition.lessonPresentation = { boundaries: { facts: ['A short proposed summary.'], title: 'A friendlier heading' } };
    setup(lesson);
    expect(wrapper.get('.lesson-prose').text()).toContain('Required qualification: consultation does not change your role.');
    expect(wrapper.get('.editorial-note').text()).toContain('Editorial content');
    expect(wrapper.get('.editorial-note').text()).toContain('A short proposed summary.');
    expect(currentHeading()).toBe('Professional boundaries');
  });
  it('saves reading and response separately and completes only after explicit Finish', async () => {
    const { saveReading, revealReflection } = setup();
    await clickAndSettle(continueButton());
    expect(saveReading).toHaveBeenCalledExactlyOnceWith('boundaries');
    expect(wrapper.get('legend').text()).toBe(question.prompt);
    expect(continueButton().attributes('disabled')).toBeDefined();
    await wrapper.findAll('input[type=radio]')[0].setValue(true);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(revealReflection).toHaveBeenCalledExactlyOnceWith('scope', 0);
    for (const text of ['Ask your supervisor', 'A request does not expand your role.', 'Why this matters']) expect(wrapper.get('.scenario-reveal').text()).toContain(text);
    expect(wrapper.text()).toContain('does not receive a passing or failing score');
    expect(wrapper.emitted('finish')).toBeUndefined();
    await clickAndSettle(continueButton());
    expect(wrapper.emitted('finish')).toBeUndefined();
    expect(button('Finish & save my learning').attributes('disabled')).toBeUndefined();
    await clickAndSettle(button('Finish & save my learning'));
    expect(wrapper.emitted('finish')).toHaveLength(1);
  });
  it('allows outline navigation without falsely recording reading or completion', async () => {
    const { saveReading, revealReflection } = setup();
    await clickAndSettle(finishChapter());
    expect(button('Finish & save my learning').attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('Review all 1 required sections and respond to all 1 scenarios first.');
    expect(saveReading).not.toHaveBeenCalled(); expect(revealReflection).not.toHaveBeenCalled();
    expect(wrapper.emitted('finish')).toBeUndefined();
    await clickAndSettle(button('Return to my next activity'));
    expect(currentHeading()).toBe('Professional boundaries');
  });
  it('marks a multipage source read only on its last page and checkpoints each page', async () => {
    const lesson = createLesson(); lesson.book.sections[0].body_html = longSource;
    const { saveReading, saveCheckpoint } = setup(lesson);
    expect(wrapper.text()).toContain('Part 1 of 2');
    await clickAndSettle(continueButton());
    expect(wrapper.text()).toContain('Part 2 of 2'); expect(saveReading).not.toHaveBeenCalled();
    expect(saveCheckpoint).toHaveBeenLastCalledWith({ slideId: 'boundaries:1', expectedCourseRevision: 'pinned-course-revision' });
    await clickAndSettle(continueButton());
    expect(saveReading).toHaveBeenCalledExactlyOnceWith('boundaries');
    expect(saveCheckpoint).toHaveBeenLastCalledWith({ slideId: 'scope', expectedCourseRevision: 'pinned-course-revision' });
    expect(wrapper.emitted('position').map(([id]) => id)).toEqual(['boundaries:0', 'boundaries:1', 'scope']);
  });
  it('does not make an optional reference into a completion requirement', async () => {
    const lesson = createLesson(); lesson.readSections = ['boundaries']; lesson.reflections = [savedFeedback()];
    lesson.book.sections.push({ slug: 'references', title: 'Reference sources', body_html: '<p>Optional reading.</p>' });
    lesson.definition.presentation = { lessons: [
      { id: 'source', title: 'Source', blocks: [{ id: 'source', type: 'source_section', sourceSlug: 'boundaries' }, { id: 'question', type: 'reflection', questionId: 'scope' }] },
      { id: 'resources', title: 'Resources', blocks: [{ id: 'reference', type: 'source_section', sourceSlug: 'references' }] }
    ] };
    const { saveReading } = setup(lesson);
    expect(wrapper.get('progress').attributes('value')).toBe('2');
    expect(button('Finish & save my learning').attributes('disabled')).toBeUndefined();
    await clickAndSettle(wrapper.findAll('.chapter-button').find((item) => item.text().includes('Resources')));
    expect(wrapper.text()).toContain('OPTIONAL REFERENCE');
    await clickAndSettle(continueButton());
    expect(saveReading).not.toHaveBeenCalled(); expect(wrapper.emitted('finish')).toBeUndefined();
  });
  it('counts only required stable IDs without duplicate legacy records inflating completion', () => {
    const lesson = createLesson(); lesson.readSections = ['boundaries', 'boundaries', 'old-removed-section'];
    lesson.reflections = [savedFeedback(), savedFeedback(), { ...savedFeedback(), id: 'old-question' }];
    lesson.attempts = [{ feedback: [savedFeedback()] }]; setup(lesson);
    expect(wrapper.get('progress').attributes('value')).toBe('2'); expect(wrapper.get('progress').attributes('max')).toBe('2');
    expect(button('Finish & save my learning').attributes('disabled')).toBeUndefined();
  });
  it('exposes the exact source section from reading and scenario feedback', async () => {
    const lesson = createLesson(); const { update } = setup(lesson);
    await clickAndSettle(button('Open full source section'));
    expect(wrapper.emitted('source')).toEqual([['boundaries']]);
    await clickAndSettle(continueButton());
    await update({ ...lesson, readSections: ['boundaries'], reflections: [savedFeedback()] });
    await clickAndSettle(button('Explore the source section'));
    expect(wrapper.emitted('source')).toEqual([['boundaries'], ['boundaries']]);
  });
});

describe('Guide saving, resume and preserved enrollments', () => {
  it('retains page and full wording after a reading save failure, then retries the same action', async () => {
    const saveReading = vi.fn().mockRejectedValueOnce(new Error('offline'));
    const controls = setup(createLesson(), { saveReading });
    saveReading.mockImplementationOnce(() => controls.persistReading('boundaries'));
    const initialPosition = stateLabel();
    await clickAndSettle(continueButton());
    expect(stateLabel()).toBe(initialPosition); expect(wrapper.get('.save-error').text()).toContain('could not be saved');
    expect(wrapper.get('.lesson-prose').text()).toContain('Required qualification');
    expect(wrapper.find('legend').exists()).toBe(false); expect(wrapper.emitted('finish')).toBeUndefined();
    await clickAndSettle(button('Retry save'));
    expect(saveReading).toHaveBeenCalledTimes(2); expect(saveReading.mock.calls.map(([slug]) => slug)).toEqual(['boundaries', 'boundaries']);
    expect(wrapper.get('legend').text()).toBe(question.prompt);
  });
  it('keeps an unsaved reflection selection and reveals no feedback until retry succeeds', async () => {
    const lesson = createLesson(); lesson.readSections = ['boundaries'];
    const revealReflection = vi.fn().mockRejectedValueOnce(new Error('offline'));
    const controls = setup(lesson, { revealReflection });
    revealReflection.mockImplementationOnce((id, answer) => controls.persistReflection(id, answer));
    await wrapper.findAll('input[type=radio]')[0].setValue(true);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.findAll('input[type=radio]')[0].element.checked).toBe(true);
    expect(wrapper.find('.scenario-reveal').exists()).toBe(false);
    expect(wrapper.get('.save-error').text()).toContain('response could not be saved');
    expect(continueButton().attributes('disabled')).toBeDefined();
    await clickAndSettle(button('Retry save'));
    expect(revealReflection.mock.calls).toEqual([['scope', 0], ['scope', 0]]);
    expect(wrapper.get('.scenario-reveal').text()).toContain('Reflection saved');
    expect(wrapper.findAll('input[type=radio]')[0].element.checked).toBe(true);
  });
  it('resumes a precise saved page while retaining section-level progress', () => {
    const lesson = createLesson(); lesson.book.sections[0].body_html = longSource; lesson.resumeCheckpoint = { slideId: 'boundaries:1' };
    const { saveReading, saveCheckpoint } = setup(lesson);
    expect(wrapper.text()).toContain('Part 2 of 2'); expect(wrapper.text()).toContain('You’re at your saved place.');
    expect(wrapper.get('progress').attributes('value')).toBe('0');
    expect(saveReading).not.toHaveBeenCalled(); expect(saveCheckpoint).not.toHaveBeenCalled();
  });
  it('falls back from a stale checkpoint to the next unfinished activity without resetting records', () => {
    const lesson = createLesson(); lesson.readSections = ['boundaries']; lesson.resumeCheckpoint = { slideId: 'removed-screen' };
    const { saveReading, revealReflection } = setup(lesson);
    expect(wrapper.get('legend').text()).toBe(question.prompt); expect(wrapper.get('progress').attributes('value')).toBe('1');
    expect(wrapper.get('.resume-banner').text()).toContain('Continue with your next unfinished activity.');
    expect(saveReading).not.toHaveBeenCalled(); expect(revealReflection).not.toHaveBeenCalled();
  });
  it('recognizes original attempt feedback and revisits it without resubmitting', async () => {
    const lesson = createLesson(); lesson.readSections = ['boundaries']; lesson.attempts = [{ id: 41, feedback: [savedFeedback('scope', 1)] }];
    const snapshot = structuredClone(lesson); const { saveReading, revealReflection, getLesson } = setup(lesson);
    expect(button('Finish & save my learning').attributes('disabled')).toBeUndefined();
    await clickAndSettle(button('Back', wrapper.get('.deck-navigation')));
    expect(wrapper.get('.scenario-reveal').text()).toContain('Ask your supervisor');
    expect(wrapper.findAll('input[type=radio]')[1].element.checked).toBe(true);
    expect(wrapper.get('fieldset').attributes('disabled')).toBeDefined();
    expect(saveReading).not.toHaveBeenCalled(); expect(revealReflection).not.toHaveBeenCalled(); expect(getLesson()).toEqual(snapshot);
  });
  it('opens a completed enrollment at its confirmation and keeps review read-only', async () => {
    const lesson = createLesson(); lesson.status = 'completed'; lesson.readSections = ['boundaries']; lesson.reflections = [savedFeedback()];
    lesson.completedAt = '2026-11-15T10:00:00Z'; lesson.resumeCheckpoint = { slideId: 'boundaries:0' };
    const { saveReading, revealReflection, saveCheckpoint, getLesson } = setup(lesson);
    expect(currentHeading()).toBe('Learning completed.');
    expect(wrapper.findAll('button').some((item) => item.text().includes('Finish & save'))).toBe(false);
    await clickAndSettle(button('Revisit lessons')); await clickAndSettle(continueButton());
    expect(wrapper.get('fieldset').attributes('disabled')).toBeDefined();
    expect(saveReading).not.toHaveBeenCalled(); expect(revealReflection).not.toHaveBeenCalled(); expect(saveCheckpoint).not.toHaveBeenCalled();
    expect(getLesson().completedAt).toBe('2026-11-15T10:00:00Z'); expect(wrapper.emitted('finish')).toBeUndefined();
  });
  it('distinguishes checkpoint failure from saved reading and retries the current position', async () => {
    const saveCheckpoint = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
    const { saveReading } = setup(createLesson(), { saveCheckpoint });
    await clickAndSettle(continueButton());
    expect(wrapper.get('legend').text()).toBe(question.prompt); expect(saveReading).toHaveBeenCalledExactlyOnceWith('boundaries');
    expect(wrapper.get('progress').attributes('value')).toBe('1');
    expect(wrapper.get('.checkpoint-error').text()).toContain('Saved reading and reflections are retained.');
    await clickAndSettle(button('Retry saving place'));
    expect(saveCheckpoint.mock.calls).toEqual([[{ slideId: 'scope', expectedCourseRevision: 'pinned-course-revision' }], [{ slideId: 'scope', expectedCourseRevision: 'pinned-course-revision' }]]);
    expect(wrapper.find('.checkpoint-error').exists()).toBe(false);
  });
  it('does not submit twice while a response is saving', async () => {
    const lesson = createLesson(); lesson.readSections = ['boundaries']; let resolveSave;
    const revealReflection = vi.fn(() => new Promise((resolve) => { resolveSave = resolve; }));
    setup(lesson, { revealReflection });
    await wrapper.findAll('input[type=radio]')[0].setValue(true);
    await wrapper.get('form').trigger('submit'); await wrapper.get('form').trigger('submit');
    expect(revealReflection).toHaveBeenCalledOnce(); expect(wrapper.get('fieldset').attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('Saving your response…'); resolveSave({}); await flushPromises();
  });
  it('clears an unsaved choice when a different enrollment opens on the same question ID', async () => {
    const lesson = createLesson(); lesson.readSections = ['boundaries']; const { update } = setup(lesson);
    await wrapper.findAll('input[type=radio]')[0].setValue(true);
    await update({ ...createLesson(), id: 12, readSections: ['boundaries'] });
    expect(wrapper.findAll('input[type=radio]').some((input) => input.element.checked)).toBe(false);
    expect(button('Explore the explanation').attributes('disabled')).toBeDefined();
  });
  it('serializes rapid outline navigation so an older checkpoint cannot overwrite the latest place', async () => {
    const pending = [];
    const saveCheckpoint = vi.fn(() => new Promise((resolve) => pending.push(resolve)));
    setup(createLesson(), { saveCheckpoint });
    await clickAndSettle(finishChapter());
    expect(saveCheckpoint).toHaveBeenCalledExactlyOnceWith({ slideId: 'finish', expectedCourseRevision: 'pinned-course-revision' });
    await clickAndSettle(wrapper.findAll('.chapter-button')[0]);
    expect(currentHeading()).toBe('Professional boundaries');
    expect(saveCheckpoint).toHaveBeenCalledTimes(1);
    pending.shift()({}); await flushPromises();
    expect(saveCheckpoint).toHaveBeenCalledTimes(2);
    expect(saveCheckpoint).toHaveBeenLastCalledWith({ slideId: 'boundaries:0', expectedCourseRevision: 'pinned-course-revision' });
    pending.shift()({}); await flushPromises();
    expect(wrapper.get('.save-state').text()).toContain('Place & progress saved');
    expect(currentHeading()).toBe('Professional boundaries');
  });
  it('drops queued old-enrollment checkpoints and ignores an old in-flight failure after switching enrollments', async () => {
    let failOldSave;
    const saveCheckpoint = vi.fn(() => new Promise((resolve, reject) => { failOldSave = reject; }));
    const { update } = setup(createLesson(), { saveCheckpoint });
    await clickAndSettle(finishChapter());
    await clickAndSettle(wrapper.findAll('.chapter-button')[0]);
    expect(saveCheckpoint).toHaveBeenCalledTimes(1);
    await update({ ...createLesson(), id: 12, courseRevision: 'a-different-pinned-revision' });
    failOldSave(new Error('Old request failed')); await flushPromises();
    expect(saveCheckpoint).toHaveBeenCalledTimes(1);
    expect(wrapper.find('.checkpoint-error').exists()).toBe(false);
    expect(wrapper.get('.save-state').text()).toBe('Ready to begin');
    expect(currentHeading()).toBe('Professional boundaries');
    expect(wrapper.get('progress').attributes('value')).toBe('0');
  });
});

describe('Source pagination and presentation coverage', () => {
  it('preserves every source paragraph and ordered-list item while removing executable HTML', () => {
    const html = '<h3>Steps</h3><ol start="4">' + Array.from({ length: 7 }, (_, i) => `<li>Original point ${i}.</li>`).join('') + '</ol><p>Final qualification.</p><script>alert(1)</script><img src="/assets/example.png" alt="Helpful diagram" onerror="alert(2)"><a href="javascript:alert(3)">Unsafe link</a>';
    const joined = sectionScreens(html).join('');
    for (let i = 0; i < 7; i++) expect(joined).toContain(`Original point ${i}.`);
    expect(joined).toContain('Final qualification.'); expect(joined).toContain('start="10"'); expect(joined).toContain('alt="Helpful diagram"');
    expect(joined).not.toContain('<script'); expect(joined).not.toContain('onerror'); expect(joined).not.toContain('javascript:');
  });
  it('keeps required source and scenarios even when presentation mapping is incomplete', () => {
    const lesson = createLesson(); lesson.definition.presentation = { lessons: [{ id: 'introduction', title: 'Introduction', blocks: [{ id: 'intro', type: 'text', text: 'Proposed introduction.', provenance: 'proposed' }] }] };
    const slides = buildGuideSlides(lesson);
    expect(slides.some((slide) => slide.kind === 'read' && slide.slug === 'boundaries')).toBe(true);
    expect(slides.filter((slide) => slide.kind === 'scenario').map((slide) => slide.question.id)).toEqual(['scope']);
    expect(firstUnfinishedSlide(slides, lesson)).toBe(slides.findIndex((slide) => slide.kind === 'read'));
  });
  it('renders each repeated source and reflection mapping once', () => {
    const lesson = createLesson();
    const blocks = [{ id: 'source', type: 'source_section', sourceSlug: 'boundaries' }, { id: 'question', type: 'reflection', questionId: 'scope' }];
    lesson.definition.presentation = { lessons: [{ id: 'one', title: 'One', blocks }, { id: 'two', title: 'Two', blocks }] };
    const slides = buildGuideSlides(lesson);
    expect(slides.filter((slide) => slide.kind === 'read')).toHaveLength(1); expect(slides.filter((slide) => slide.kind === 'scenario')).toHaveLength(1);
  });
});

describe('Shared training media and accessible alternatives', () => {
  it('resolves known offline review images without changing default application URLs', () => {
    const path='/assets/plotline/learning/illustration.png';
    const data='data:image/png;base64,iVBORw0KGgo=';
    wrapper=mount(Media,{props:{block:{id:'illustration',type:'image',url:path,alt:'Colleagues coordinating support.'}},global:{provide:{plotlineTrainingAssetResolver:value=>value===path?data:value}}});
    expect(wrapper.get('img').attributes('src')).toBe(data);
    expect(wrapper.get('img').attributes('alt')).toBe('Colleagues coordinating support.');
    wrapper.unmount();
    wrapper=mount(Media,{props:{block:{id:'illustration',type:'image',url:path,alt:'Colleagues coordinating support.'}}});
    expect(wrapper.get('img').attributes('src')).toBe(path);
  });
  it('keeps inline image URLs disabled without a review resolver and rejects SVG data', () => {
    wrapper=mount(Media,{props:{block:{id:'inline',type:'image',url:'data:image/png;base64,iVBORw0KGgo=',alt:'Example'}}});
    expect(wrapper.find('img').exists()).toBe(false);
    wrapper.unmount();
    wrapper=mount(Media,{props:{block:{id:'unsafe',type:'image',url:'/image.svg',alt:'Example'}},global:{provide:{plotlineTrainingAssetResolver:()=> 'data:image/svg+xml,<svg onload="alert(1)"></svg>'}}});
    expect(wrapper.find('img').exists()).toBe(false);
  });
  it('labels proposed text and never interprets author text as executable markup', () => {
    wrapper = mount(Media, { props: { block: { id: 'intro', type: 'text', text: '<img onerror=alert(1)>Proposed explanation.', provenance: 'proposed' } } });
    expect(wrapper.text()).toContain('Proposed learning content'); expect(wrapper.text()).toContain('<img onerror=alert(1)>'); expect(wrapper.find('img').exists()).toBe(false);
  });
  it('shows missing video and transcript state without inventing playable media', () => {
    wrapper = mount(Media, { props: { block: { id: 'video', type: 'video', title: 'Walkthrough', url: '' } } });
    expect(wrapper.text()).toContain('Video asset needed'); expect(wrapper.text()).toContain('A text transcript has not been provided.');
    expect(wrapper.find('video').exists()).toBe(false); expect(wrapper.find('iframe').exists()).toBe(false);
  });
  it('provides supplied captions and transcript with explicit media error feedback', async () => {
    wrapper = mount(Media, { props: { block: { id: 'video', type: 'video', title: 'Walkthrough', url: '/uploads/training_media/walkthrough.mp4', captionsUrl: '/uploads/training_media/walkthrough.vtt', transcript: 'The complete supplied narration.' } } });
    expect(wrapper.get('video').attributes('controls')).toBeDefined(); expect(wrapper.get('track').attributes('kind')).toBe('captions');
    expect(wrapper.get('track').attributes('src')).toContain('walkthrough.vtt'); expect(wrapper.get('.video-transcript').text()).toContain('The complete supplied narration.');
    await wrapper.get('video').trigger('error'); expect(wrapper.get('[role=alert]').text()).toContain('The video could not be loaded.');
  });
  it('loads external video only after the explicit load action', async () => {
    wrapper = mount(Media, { props: { block: { id: 'external', type: 'video', title: 'External walkthrough', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', transcript: 'A supplied transcript.' } } });
    expect(wrapper.find('iframe').exists()).toBe(false); await clickAndSettle(button('Load video'));
    expect(wrapper.get('iframe').attributes('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'); expect(wrapper.get('iframe').attributes('title')).toBe('External walkthrough');
  });
  it('supports button-operated slides and a complete text alternative', async () => {
    wrapper = mount(Media, { props: { block: { id: 'slides', type: 'slides', title: 'Walkthrough slides', slides: [{ title: 'First step', text: 'Read the course outline.' }, { title: 'Second step', text: 'Check the save confirmation.', imageAlt: 'A save status beside the course title.' }] } } });
    expect(wrapper.get('.slide-canvas').text()).toContain('First step'); expect(button('Previous slide').attributes('disabled')).toBeDefined();
    await clickAndSettle(button('Next slide'));
    expect(wrapper.get('.slide-canvas').text()).toContain('Second step'); expect(button('Next slide').attributes('disabled')).toBeDefined();
    for (const text of ['Read all slides as text', 'Read the course outline.', 'Check the save confirmation.', 'A save status beside the course title.']) expect(wrapper.get('details').text()).toContain(text);
  });
});
