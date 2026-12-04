import { describe, it, expect } from 'vitest';
import { normalizeQuizDataForEditor, normalizeQuizDataForLearner } from '../trainingContentNormalize.js';

describe('learner assessment normalization', () => {
  it('preserves authored order and retry/feedback metadata without returning answer keys', () => {
    const source = { title: 'Software assessment', minimumScore: 80, maxAttempts: 3, allowRetake: true, randomizeAnswers: false,
      questions: [{ id: 'save', question: 'Which action saves progress?', type: 'multiple_choice', options: ['Close the window', 'Continue', 'Refresh'], correctAnswer: 1, explanation: 'Continue saves this step.', remediationHtml: '<p>Review the lesson.</p>' }] };
    const normalized = normalizeQuizDataForLearner(source);
    expect(normalized.questions[0].options).toEqual(source.questions[0].options);
    expect(normalized.questions[0]).not.toHaveProperty('correctAnswer');
    expect(normalized.questions[0].explanation).toBe(source.questions[0].explanation);
    expect(normalized.questions[0].remediationHtml).toBe(source.questions[0].remediationHtml);
    expect(normalized.maxAttempts).toBe(3);
    expect(normalized.minimumScore).toBe(80);
    expect(source.questions[0].correctAnswer).toBe(1);
  });
  it.each([null, 0, 75, 100])('preserves authored minimumScore %s', minimumScore => {
    expect(normalizeQuizDataForLearner({ minimumScore, questions: [] }).minimumScore).toBe(minimumScore);
  });
  it('does not invent a passing threshold when the backend default is in use', () => {
    expect(normalizeQuizDataForLearner({ questions: [] })).not.toHaveProperty('minimumScore');
  });
  it('renders object options without needing a correctAnswer', () => {
    const result = normalizeQuizDataForLearner({ questions: [{ type: 'multiple_choice', options: [{ text: 'First' }, { label: 'Second' }] }] });
    expect(result.questions[0].options).toEqual(['First', 'Second']);
  });
  it('retains legacy editor first-answer convention and metadata without imposing it on learner playback', () => {
    const source = { maxAttempts: 2, minimumScore: null, questions: [{ question: 'Prompt', type: 'multiple_choice', options: ['A', 'B'], correctAnswer: 1, explanation: 'B because…' }] };
    const editor = normalizeQuizDataForEditor(source);
    expect(editor.questions[0].options.map(o => o.text)).toEqual(['B', 'A']);
    expect(editor.maxAttempts).toBe(2);
    expect(editor.minimumScore).toBeNull();
    expect(editor.questions[0].explanation).toBe('B because…');
    expect(normalizeQuizDataForLearner(source).questions[0].options).toEqual(['A', 'B']);
  });
});
