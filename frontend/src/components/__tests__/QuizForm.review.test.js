import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { ref } from 'vue';
vi.mock('../../services/api', () => ({ default: { post: vi.fn(() => { throw new Error('A test transport is required'); }) } }));
import QuizForm from '../QuizForm.vue';

const questions = [
  { id: 'save', type: 'multiple_choice', question: 'What saves your place?', options: ['Refresh', 'Continue', 'Close'] },
  { id: 'review', type: 'true_false', question: 'Practice changes your official score.' }
];
const content = () => ({ title: 'Practice software walkthrough', minimumScore: 80, allowRetake: true, maxAttempts: 3, randomizeAnswers: false, questions: structuredClone(questions) });
const result = (overrides = {}) => ({ attempt: { score: 50 }, passed: false, minimumScore: 80, attemptCount: 1, maxAttempts: 3, allowRetake: true,
  remediation: [{ questionIndex: 0, question: 'What saves your place?', explanation: 'Use Continue after reviewing.', remediationHtml: '<p>Review <strong>saving</strong>.</p>' }], ...overrides });
const mounted = [];
function create(props = {}, options = {}) {
  const wrapper = mount(QuizForm, { props: { moduleId: 42, content: content(), http: { post: vi.fn().mockResolvedValue({ data: result() }) }, ...props }, attachTo: document.body, ...options });
  mounted.push(wrapper); return wrapper;
}
afterEach(() => { for (const w of mounted.splice(0)) w.unmount(); document.body.innerHTML = ''; });
async function answerAll(wrapper) {
  const groups = wrapper.findAll('fieldset');
  await groups[0].findAll('input')[1].setValue(true);
  await groups[1].findAll('input')[1].setValue(true);
}
async function submit(wrapper) { await wrapper.find('form').trigger('submit'); await flushPromises(); }

describe('QuizForm real assessment behavior with supplied API contracts', () => {
  it('uses accessible fieldsets and preserves authored options without keys', async () => {
    const wrapper = create();
    expect(wrapper.findAll('fieldset')).toHaveLength(2);
    expect(wrapper.findAll('legend')[0].text()).toContain('What saves your place?');
    expect(wrapper.findAll('fieldset')[0].findAll('label').map(x => x.text())).toEqual(['Refresh', 'Continue', 'Close']);
    expect(wrapper.text()).toContain('Graded assessment');
  });
  it('submits selected strings in question order, then uses server score and remediation', async () => {
    const post = vi.fn().mockResolvedValue({ data: result() });
    const wrapper = create({ http: { post } });
    await answerAll(wrapper); await submit(wrapper);
    expect(post).toHaveBeenCalledWith('/quizzes/42/submit', { answers: ['Continue', 'false'] });
    expect(wrapper.text()).toContain('Not yet passed');
    expect(wrapper.text()).toContain('50%');
    expect(wrapper.text()).toContain('Use Continue after reviewing.');
    expect(wrapper.emitted('quiz-completed')[0][0]).toMatchObject({ score: 50, passed: false, totalQuestions: 2 });
    expect(document.activeElement.getAttribute('aria-label')).toBe('Assessment result');
  });
  it('keeps answers through a failed submission and retries visibly', async () => {
    const post = vi.fn().mockRejectedValueOnce({ response: { data: { error: { message: 'Connection interrupted. Your answers are still here.' } } } }).mockResolvedValueOnce({ data: result({ attempt: { score: 100 }, passed: true }) });
    const wrapper = create({ http: { post } });
    await answerAll(wrapper); await submit(wrapper);
    expect(wrapper.find('[role="alert"]').text()).toContain('Connection interrupted');
    expect(document.activeElement).toBe(wrapper.find('[role="alert"]').element);
    expect(wrapper.findAll('input:checked').map(x => x.element.value)).toEqual(['Continue', 'false']);
    expect(wrapper.emitted('quiz-completed')).toBeUndefined();
    await wrapper.find('[role="alert"] button').trigger('click'); await flushPromises();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toEqual({ answers: ['Continue', 'false'] });
    expect(wrapper.text()).toContain('Passed');
    expect(wrapper.emitted('quiz-completed')).toHaveLength(1);
  });
  it('prevents duplicate in-flight submissions', async () => {
    let resolve;
    const post = vi.fn(() => new Promise(r => { resolve = r; }));
    const wrapper = create({ http: { post } });
    await answerAll(wrapper); await wrapper.find('form').trigger('submit'); await wrapper.find('form').trigger('submit');
    expect(post).toHaveBeenCalledTimes(1);
    expect(wrapper.find('fieldset').attributes('disabled')).toBeDefined();
    resolve({ data: result() }); await flushPromises();
  });
  it('requires every answer before invoking the grading endpoint', async () => {
    const post = vi.fn(); const wrapper = create({ http: { post } });
    await submit(wrapper);
    expect(post).not.toHaveBeenCalled();
    expect(wrapper.find('[role="alert"]').text()).toContain('Answer every question');
  });
  it('honors the final allowed attempt even when allowRetake was omitted or optimistic', async () => {
    const wrapper = create({ initialResult: result({ attemptCount: 3, allowRetake: true }) });
    expect(wrapper.text()).toContain('Attempt 3 of 3');
    expect(wrapper.text()).toContain('No retakes remain');
    expect(wrapper.findAll('button').some(b => b.text() === 'Try again')).toBe(false);
  });
  it('honors server refusal and preserves the failure state without inventing a score', async () => {
    const post = vi.fn().mockRejectedValue({ response: { data: { error: { message: 'Maximum attempts (3) reached' }, attemptCount: 3, maxAttempts: 3 } } });
    const wrapper = create({ http: { post } });
    await answerAll(wrapper); await submit(wrapper);
    expect(wrapper.text()).toContain('No attempts remain');
    expect(wrapper.find('[role="alert"] button').exists()).toBe(false);
    expect(wrapper.emitted('quiz-completed')).toBeUndefined();
  });
  it('a retake clears only local form state and retains the attempt count', async () => {
    const wrapper = create({ initialResult: result() });
    await wrapper.findAll('button').find(b => b.text() === 'Try again').trigger('click');
    expect(wrapper.find('form').exists()).toBe(true);
    expect(wrapper.findAll('input:checked')).toHaveLength(0);
    await answerAll(wrapper); await submit(wrapper);
    expect(wrapper.emitted('quiz-completed')).toHaveLength(1);
  });
  it('never allows a read-only completed training to retake', () => {
    const wrapper = create({ disabled: true, initialResult: result() });
    expect(wrapper.find('form').exists()).toBe(false);
    expect(wrapper.findAll('button').some(b => b.text() === 'Try again')).toBe(false);
  });
  it('sanitizes server remediation before rich rendering', () => {
    const wrapper = create({ initialResult: result({ remediation: [{ questionIndex: 0, question: 'Saved feedback', remediationHtml: '<p>Allowed <strong>emphasis</strong></p><img src="x" onerror="alert(1)"><script>alert(2)</script>' }] }) });
    expect(wrapper.find('.remediation-html strong').text()).toBe('emphasis');
    expect(wrapper.find('.remediation-html').html()).not.toMatch(/<script|onerror=/i);
  });
  it('keeps the existing pre-hire portal transport ahead of the optional review transport', async () => {
    const portalPost = vi.fn().mockResolvedValue({ data: result() }); const post = vi.fn();
    const wrapper = create({ http: { post } }, { global: { provide: { portalTraining: { enabled: ref(true), post: portalPost } } } });
    await answerAll(wrapper); await submit(wrapper);
    expect(portalPost).toHaveBeenCalledWith('/quiz', { answers: ['Continue', 'false'] });
    expect(post).not.toHaveBeenCalled();
  });
  it('ignores a delayed response after the caller navigates to another module', async () => {
    let resolve;
    const post = vi.fn(() => new Promise(r => { resolve = r; }));
    const wrapper = create({ http: { post } });
    await answerAll(wrapper); await wrapper.find('form').trigger('submit');
    await wrapper.setProps({ moduleId: 99, content: content() });
    resolve({ data: result({ attempt: { score: 100 }, passed: true }) }); await flushPromises();
    expect(wrapper.find('form').exists()).toBe(true);
    expect(wrapper.findAll('input:checked')).toHaveLength(0);
    expect(wrapper.emitted('quiz-completed')).toBeUndefined();
  });
  it('randomizes options without changing selected answer text or question order', async () => {
    const post = vi.fn().mockResolvedValue({ data: result() });
    const wrapper = create({ content: { ...content(), randomizeAnswers: true }, http: { post } });
    const first = wrapper.findAll('fieldset')[0];
    await first.findAll('input').find(i => i.element.value === 'Continue').setValue(true);
    await wrapper.findAll('fieldset')[1].findAll('input')[1].setValue(true);
    await submit(wrapper);
    expect(post.mock.calls[0][1]).toEqual({ answers: ['Continue', 'false'] });
  });
});
