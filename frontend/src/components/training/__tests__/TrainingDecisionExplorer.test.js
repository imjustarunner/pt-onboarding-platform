import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import Explorer from '../TrainingDecisionExplorer.vue';
import Media from '../TrainingMediaBlock.vue';
import Deck from '../GuideLessonDeck.vue';

const makeBlock = () => ({
  id: 'role-practice', type: 'decision_explorer', provenance: 'proposed',
  title: 'A request outside your role',
  context: 'A colleague asks you to perform a task outside your assigned responsibilities.',
  prompt: 'Which response would you explore?',
  options: [
    { id: 'ask', label: 'Clarify the request with the appropriate supervisor.', feedbackTitle: 'Clarify the responsibility.', feedback: 'The supplied guide directs you to resolve uncertainty before acting.', sourceSlug: 'boundaries', feedbackTone: 'affirm' },
    { id: 'proceed', label: 'Proceed because a colleague asked.', feedbackTitle: 'The request does not change your role.', feedback: 'Pause and consult the appropriate supervisor rather than assuming new authority.', sourceSlug: 'boundaries', feedbackTone: 'redirect' },
    { id: 'reference', label: 'Find the relevant source section.', feedbackTitle: 'Keep the source close.', feedback: 'The source passage describes the role boundaries and consultation route.', sourceSlug: 'boundaries', feedbackTone: 'affirm' }
  ],
  takeaway: 'A request does not expand your role. Consult the supplied source and appropriate supervisor.'
});

let wrapper;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; });
async function click(control) { await control.trigger('click'); await flushPromises(); }
function mountExplorer(block = makeBlock()) { wrapper = mount(Explorer, { props: { block }, attachTo: document.body }); return wrapper; }
function makeLesson(id = 21) {
  return {
    id, courseRevision: 'pinned-edition', status: 'in_progress', readSections: [], reflections: [], attempts: [],
    resumeCheckpoint: { slideId: 'block:role-practice' },
    definition: {
      title: 'Professional practice', requiredSections: ['boundaries'],
      questions: [{ id: 'scope', prompt: 'What should you do?', options: ['Clarify', 'Assume'], sourceSlug: 'boundaries' }],
      presentation: { lessons: [{ id: 'roles', title: 'Roles and responsibility', blocks: [makeBlock(), { id: 'read-role', type: 'source_section', sourceSlug: 'boundaries' }, { id: 'reflect-role', type: 'reflection', questionId: 'scope' }] }] }
    },
    book: { sections: [{ slug: 'boundaries', title: 'The approved source', body_html: '<p>Work within your assigned role. Consult your supervisor when unsure.</p>' }] }
  };
}

describe('Optional decision exploration', () => {
  it('starts with accessible native choice buttons and no automatic selection', () => {
    mountExplorer();
    expect(wrapper.text()).toContain('Optional · No score');
    expect(wrapper.get('.decision-context').text()).toContain('A colleague asks you');
    const choices = wrapper.findAll('.decision-option');
    expect(choices).toHaveLength(3);
    for (const choice of choices) { expect(choice.element.tagName).toBe('BUTTON'); expect(choice.attributes('aria-pressed')).toBe('false'); }
    expect(wrapper.find('.decision-feedback h5').text()).toBe('Your reasoning matters.');
    expect(wrapper.emitted('source')).toBeUndefined();
  });

  it('reveals the selected explanation, marks the choice and moves keyboard focus to the result', async () => {
    mountExplorer();
    await click(wrapper.findAll('.decision-option')[0]);
    expect(wrapper.get('.decision-feedback').classes()).toContain('feedback-affirm');
    expect(wrapper.get('.decision-feedback h5').text()).toBe('Clarify the responsibility.');
    expect(wrapper.get('.feedback-copy').text()).toContain('resolve uncertainty before acting');
    expect(wrapper.get('.decision-option').attributes('aria-pressed')).toBe('true');
    expect(wrapper.get('.decision-option').text()).toContain('Your selection');
    expect(document.activeElement).toBe(wrapper.get('.decision-feedback h5').element);
    expect(wrapper.get('.decision-takeaway').text()).toContain('A request does not expand your role.');
  });

  it('gives source-based redirection without a score or failed-attempt record', async () => {
    mountExplorer();
    await click(wrapper.findAll('.decision-option')[1]);
    expect(wrapper.get('.decision-feedback').classes()).toContain('feedback-redirect');
    expect(wrapper.get('.decision-feedback').text()).toContain('The request does not change your role.');
    expect(wrapper.get('.decision-feedback').text()).toContain('Pause and consult');
    for (const event of ['answer', 'score', 'submit', 'complete', 'progress', 'finish']) expect(wrapper.emitted(event)).toBeUndefined();
    expect(wrapper.text()).not.toContain('Failed attempt');
  });

  it('allows exploring every response and changes only local exploration state', async () => {
    const block = makeBlock(); const original = structuredClone(block);
    mountExplorer(block);
    for (let index = 0; index < block.options.length; index++) {
      await click(wrapper.findAll('.decision-option')[index]);
      expect(wrapper.get('.decision-feedback h5').text()).toBe(block.options[index].feedbackTitle);
      expect(wrapper.findAll('.decision-option').filter(choice => choice.attributes('aria-pressed') === 'true')).toHaveLength(1);
    }
    expect(block).toEqual(original);
    expect(wrapper.emitted('source')).toBeUndefined();
  });

  it('emits the authored source slug from the selected feedback', async () => {
    mountExplorer();
    await click(wrapper.findAll('.decision-option')[2]);
    await click(wrapper.get('.decision-feedback .decision-source'));
    expect(wrapper.emitted('source')).toEqual([['boundaries']]);
  });

  it('provides all choices, explanations and takeaway in a native text alternative', async () => {
    const block = makeBlock(); mountExplorer(block);
    const comparison = wrapper.get('.decision-comparison');
    expect(comparison.element.tagName).toBe('DETAILS');
    expect(comparison.get('summary').text()).toContain('Compare all responses');
    for (const option of block.options) for (const text of [option.label, option.feedbackTitle, option.feedback]) expect(comparison.text()).toContain(text);
    expect(comparison.text()).toContain(block.takeaway);
    await click(comparison.findAll('.decision-source')[1]);
    expect(wrapper.emitted('source')).toEqual([['boundaries']]);
    expect(wrapper.get('.decision-option').attributes('aria-pressed')).toBe('false');
  });

  it('resets the choice, closes comparison and returns focus for another try', async () => {
    mountExplorer();
    await click(wrapper.findAll('.decision-option')[1]);
    wrapper.get('details').element.open = true;
    await click(wrapper.get('.decision-reset'));
    expect(wrapper.find('.decision-feedback').classes()).toContain('feedback-empty');
    expect(wrapper.find('.decision-takeaway').exists()).toBe(false);
    expect(wrapper.get('details').element.open).toBe(false);
    expect(document.activeElement).toBe(wrapper.get('.decision-option').element);
  });

  it('clears transient activity state when a different block is supplied', async () => {
    mountExplorer();
    await click(wrapper.findAll('.decision-option')[0]);
    await wrapper.setProps({ block: { ...makeBlock(), id: 'a-different-practice' } });
    await flushPromises();
    expect(wrapper.get('.decision-feedback').classes()).toContain('feedback-empty');
    expect(wrapper.findAll('.decision-option').every(choice => choice.attributes('aria-pressed') === 'false')).toBe(true);
  });

  it('renders authored text as text rather than executable HTML', async () => {
    const block = makeBlock();
    block.context = '<img src=x onerror=alert(1)>Context';
    block.prompt = '<script>alert(2)</script>Prompt';
    block.options[0].label = '<button onclick=alert(3)>Choice</button>';
    block.options[0].feedback = '<img src=x onerror=alert(4)>Feedback';
    mountExplorer(block);
    await click(wrapper.findAll('.decision-option')[0]);
    expect(wrapper.text()).toContain(block.context); expect(wrapper.text()).toContain(block.prompt);
    expect(wrapper.get('.feedback-copy').text()).toContain(block.options[0].feedback);
    expect(wrapper.find('img').exists()).toBe(false); expect(wrapper.find('script').exists()).toBe(false);
    expect(wrapper.find('[onclick]').exists()).toBe(false);
  });

  it('uses unique control and heading identities when multiple explorers share an app', () => {
    wrapper = mount(defineComponent({ components: { Explorer }, setup: () => ({ block: makeBlock() }), template: '<div><Explorer :block="block"/><Explorer :block="block"/></div>' }));
    const ids = wrapper.findAll('[id]').map(node => node.attributes('id'));
    expect(new Set(ids).size).toBe(ids.length);
    for (const group of wrapper.findAll('.decision-options')) expect(wrapper.find(`#${group.attributes('aria-labelledby')}`).exists()).toBe(true);
  });
});

describe('Shared media and course integration', () => {
  it('renders the actual explorer through shared media with proposed labeling and source forwarding', async () => {
    wrapper = mount(Media, { props: { block: makeBlock() } });
    expect(wrapper.text()).toContain('Proposed learning content');
    expect(wrapper.findComponent(Explorer).exists()).toBe(true);
    await click(wrapper.findAll('.decision-option')[0]);
    await click(wrapper.get('.decision-feedback .decision-source'));
    expect(wrapper.emitted('source')).toEqual([['boundaries']]);
  });

  it('opens sources from the actual deck without marking reading, answers or completion', async () => {
    const saveReading = vi.fn(); const revealReflection = vi.fn(); const saveCheckpoint = vi.fn().mockResolvedValue({});
    wrapper = mount(Deck, { props: { lesson: makeLesson(), saveReading, revealReflection, saveCheckpoint } });
    expect(wrapper.findComponent(Explorer).exists()).toBe(true);
    await click(wrapper.findAll('.decision-option')[0]);
    await click(wrapper.get('.decision-feedback .decision-source'));
    expect(wrapper.emitted('source')).toEqual([['boundaries']]);
    expect(wrapper.get('progress').attributes('value')).toBe('0');
    expect(saveReading).not.toHaveBeenCalled(); expect(revealReflection).not.toHaveBeenCalled(); expect(saveCheckpoint).not.toHaveBeenCalled();
    expect(wrapper.emitted('finish')).toBeUndefined();
  });

  it('allows optional exploration to be skipped while preserving required-reading gates', async () => {
    const saveReading = vi.fn(); const revealReflection = vi.fn(); const saveCheckpoint = vi.fn().mockResolvedValue({});
    wrapper = mount(Deck, { props: { lesson: makeLesson(), saveReading, revealReflection, saveCheckpoint } });
    const next = wrapper.get('.deck-navigation').findAll('button').find(button => button.text().includes('Continue'));
    expect(next.attributes('disabled')).toBeUndefined();
    await click(next);
    expect(wrapper.get('.lesson-prose').text()).toContain('Work within your assigned role.');
    expect(wrapper.get('progress').attributes('value')).toBe('0');
    expect(saveReading).not.toHaveBeenCalled(); expect(revealReflection).not.toHaveBeenCalled();
    expect(saveCheckpoint).toHaveBeenLastCalledWith({ slideId: 'boundaries:0', expectedCourseRevision: 'pinned-edition' });
    expect(wrapper.emitted('finish')).toBeUndefined();
  });

  it('does not carry a choice to a different enrollment on the same block', async () => {
    wrapper = mount(Deck, { props: { lesson: makeLesson(21), saveReading: vi.fn(), revealReflection: vi.fn() } });
    await click(wrapper.findAll('.decision-option')[1]);
    expect(wrapper.get('.decision-feedback').classes()).toContain('feedback-redirect');
    await wrapper.setProps({ lesson: makeLesson(22) }); await flushPromises();
    expect(wrapper.get('.decision-feedback').classes()).toContain('feedback-empty');
    expect(wrapper.findAll('.decision-option').every(button => button.attributes('aria-pressed') === 'false')).toBe(true);
  });
});
