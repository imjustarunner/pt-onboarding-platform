<template>
  <section class="quiz-container" :aria-label="content.title || 'Graded assessment'" :aria-busy="submitting">
    <header class="quiz-header">
      <p class="assessment-label">Graded assessment</p>
      <h3 v-if="content.title">{{ content.title }}</h3>
      <p v-if="content.description">{{ content.description }}</p>
      <p class="assessment-rules">
        <span v-if="effectiveMinimum != null">{{ effectiveMinimum }}% required to pass.</span>
        <span v-if="effectiveMax"> Up to {{ effectiveMax }} {{ effectiveMax === 1 ? 'attempt' : 'attempts' }}.</span>
        <span v-if="content.allowRetake === false"> One submission; retakes are unavailable.</span>
      </p>
    </header>

    <div v-if="errorMessage" ref="errorSummary" class="quiz-error" role="alert" tabindex="-1">
      <strong>Submission needs attention</strong>
      <p>{{ errorMessage }}</p>
      <button v-if="!attemptsLocked && !disabled && !submitted" type="button" class="quiz-button" :disabled="submitting" @click="submitQuiz">{{ submitting ? 'Submitting…' : 'Retry submission' }}</button>
    </div>

    <section v-if="submitted && lastScore !== null" ref="resultSummary" class="quiz-result" aria-label="Assessment result" tabindex="-1" aria-live="polite">
      <span :class="['result-badge', passed ? 'passed' : 'failed']">{{ passed ? 'Passed' : 'Not yet passed' }}</span>
      <h3 class="score">{{ lastScore }}<span>%</span></h3>
      <p v-if="effectiveMinimum != null" class="minimum-score">{{ effectiveMinimum }}% required to pass</p>
      <p v-if="attemptCount != null" class="attempt-meta">Attempt {{ attemptCount }}<span v-if="effectiveMax"> of {{ effectiveMax }}</span></p>
      <div v-if="!passed && remediation.length" class="remediation-panel">
        <h4>Review before trying again</h4>
        <article v-for="(item, index) in remediation" :key="`${item.questionIndex ?? index}`" class="remediation-item">
          <h5>{{ item.question }}</h5>
          <p v-if="item.explanation">{{ item.explanation }}</p>
          <div v-if="item.remediationHtml" class="remediation-html" v-html="cleanHtml(item.remediationHtml)" />
        </article>
      </div>
      <button v-if="!passed && canRetake && !disabled" type="button" @click="resetQuiz" class="quiz-button primary">Try again</button>
      <p v-else-if="!passed && !canRetake" class="muted">No retakes remain. Contact your training administrator for the next step.</p>
      <p v-if="passed" class="muted">Your assessment result is saved. Complete any remaining lesson requirements to finish the training.</p>
    </section>

    <p v-else-if="disabled" class="quiz-disabled" role="status">This assessment is closed. Your existing training record is preserved.</p>
    <p v-else-if="attemptsLocked" class="quiz-disabled" role="status">No attempts remain. Contact your training administrator for the next step.</p>
    <p v-else-if="!displayQuestions.length" class="quiz-disabled" role="status">This assessment has no questions. Contact your training administrator.</p>
    <form v-else @submit.prevent="submitQuiz" class="quiz-form">
      <fieldset v-for="(question, index) in displayQuestions" :key="question.id || index" class="question-item" :disabled="submitting">
        <legend><span class="question-number">Question {{ index + 1 }} of {{ displayQuestions.length }}</span><span class="question-text">{{ question.question }}</span></legend>
        <p class="question-type">{{ getQuestionTypeLabel(question.type) }}</p>
        <div v-if="question.type === 'multiple_choice'" class="options">
          <label v-for="(option, optIndex) in question.options" :key="optIndex" class="option-label" :class="{ selected: answers[index] === optionDisplayText(option) }">
            <input type="radio" :name="`${instanceId}-question-${index}`" :value="optionDisplayText(option)" v-model="answers[index]" required />
            <span>{{ optionDisplayText(option) }}</span>
          </label>
        </div>
        <div v-else-if="question.type === 'true_false'" class="options">
          <label v-for="value in ['true', 'false']" :key="value" class="option-label" :class="{ selected: answers[index] === value }">
            <input type="radio" :name="`${instanceId}-question-${index}`" :value="value" v-model="answers[index]" required />
            <span>{{ value === 'true' ? 'True' : 'False' }}</span>
          </label>
        </div>
        <div v-else-if="question.type === 'text'" class="text-answer">
          <label :for="`${instanceId}-answer-${index}`" class="sr-only">Your answer to question {{ index + 1 }}</label>
          <textarea :id="`${instanceId}-answer-${index}`" v-model="answers[index]" :placeholder="question.placeholder || 'Enter your answer'" required rows="3" />
        </div>
      </fieldset>
      <footer class="quiz-actions">
        <p role="status">{{ answeredCount }} of {{ displayQuestions.length }} answered</p>
        <button type="submit" class="quiz-button primary" :disabled="submitting">{{ submitting ? 'Submitting…' : 'Submit assessment' }}</button>
      </footer>
    </form>
  </section>
</template>

<script setup>
import { ref, computed, nextTick, watch, inject, useId, onBeforeUnmount } from 'vue';
import DOMPurify from 'dompurify';
import api from '../services/api';
import { optionDisplayText } from '../utils/trainingContentNormalize.js';

const portalTraining = inject('portalTraining', null);
const props = defineProps({
  moduleId: { type: [String, Number], required: true },
  content: { type: Object, required: true },
  disabled: { type: Boolean, default: false },
  // The app keeps its existing API client. An isolated review can inject a
  // deterministic transport without changing the real assessment component.
  http: { type: Object, default: null },
  // Optional caller-owned server result for a resumed assessment. This never
  // manufactures an attempt or regrades an existing score in the browser.
  initialResult: { type: Object, default: null }
});
const emit = defineEmits(['quiz-completed']);
const instanceId = `quiz-${useId()}`;
let stateVersion = 0;
const answers = ref([]), submitted = ref(false), submitting = ref(false);
const lastScore = ref(null), passed = ref(false), remediation = ref([]);
const serverRetakesAllowed = ref(true), attemptCount = ref(null), maxAttempts = ref(null), minimumScore = ref(null);
const shuffledQuestions = ref([]), errorMessage = ref(''), errorSummary = ref(null), resultSummary = ref(null);
const positiveLimit = value => Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const effectiveMax = computed(() => positiveLimit(maxAttempts.value ?? props.content.maxAttempts));
const effectiveMinimum = computed(() => minimumScore.value ?? props.content.minimumScore ?? null);
const attemptsLocked = computed(() => (effectiveMax.value != null && attemptCount.value != null && attemptCount.value >= effectiveMax.value) || (props.content.allowRetake === false && Number(attemptCount.value) > 0) || !serverRetakesAllowed.value);
const canRetake = computed(() => !attemptsLocked.value && props.content.allowRetake !== false);
const displayQuestions = computed(() => props.content.randomizeAnswers ? shuffledQuestions.value : (props.content.questions || []));
const answeredCount = computed(() => answers.value.filter(answer => answer != null && String(answer).trim() !== '').length);
const cleanHtml = value => DOMPurify.sanitize(String(value || ''), { USE_PROFILES: { html: true } });

function shuffle(array) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; }
  return result;
}
function initializeQuestions() {
  const questions = Array.isArray(props.content.questions) ? props.content.questions : [];
  answers.value = new Array(questions.length).fill('');
  // Only options are shuffled. Submissions always send their displayed text,
  // in the original question order. A correct-answer key is unnecessary.
  shuffledQuestions.value = questions.map(question => ({ ...question, ...(question.type === 'multiple_choice' ? { options: props.content.randomizeAnswers ? shuffle(question.options || []) : [...(question.options || [])] } : {}) }));
}
function getQuestionTypeLabel(type) { return ({ multiple_choice: 'Choose one response', true_false: 'Choose true or false', text: 'Write your answer' })[type] || 'Choose a response'; }
async function focusError(message) { errorMessage.value = message; await nextTick(); errorSummary.value?.focus(); }
function applyResult(data) {
  const score = data.attempt?.score ?? data.score;
  if (score == null || !Number.isFinite(Number(score)) || typeof data.passed !== 'boolean') throw new Error('The assessment result could not be confirmed. Your answers are still here. Try again.');
  lastScore.value = Number(score); passed.value = data.passed;
  remediation.value = Array.isArray(data.remediation) ? data.remediation : [];
  serverRetakesAllowed.value = data.allowRetake !== false;
  attemptCount.value = data.attemptCount != null ? Number(data.attemptCount) : attemptCount.value;
  maxAttempts.value = data.maxAttempts ?? props.content.maxAttempts ?? null;
  minimumScore.value = data.minimumScore ?? props.content.minimumScore ?? null;
  submitted.value = true;
}
async function submitQuiz() {
  if (submitting.value || submitted.value || props.disabled || attemptsLocked.value) return;
  if (!displayQuestions.value.length || answeredCount.value !== displayQuestions.value.length) { await focusError('Answer every question before submitting.'); return; }
  errorMessage.value = ''; submitting.value = true;
  const requestVersion = stateVersion;
  try {
    const payload = { answers: [...answers.value] };
    const response = portalTraining?.enabled.value
      ? await portalTraining.post('/quiz', payload)
      : await (props.http || api).post(`/quizzes/${props.moduleId}/submit`, payload);
    if (requestVersion !== stateVersion) return;
    applyResult(response.data || {});
    emit('quiz-completed', { score: lastScore.value, passed: passed.value, totalQuestions: displayQuestions.value.length, minimumScore: minimumScore.value, remediation: remediation.value });
    await nextTick(); resultSummary.value?.focus();
  } catch (error) {
    if (requestVersion !== stateVersion) return;
    const data = error.response?.data || {};
    if (data.attemptCount != null) attemptCount.value = Number(data.attemptCount);
    if (data.maxAttempts != null) maxAttempts.value = data.maxAttempts;
    if (data.allowRetake === false) serverRetakesAllowed.value = false;
    await focusError(data.error?.message || error.message || 'We could not confirm your submission. Your answers are still here. Try again.');
  } finally { if (requestVersion === stateVersion) submitting.value = false; }
}
async function resetQuiz() {
  if (!canRetake.value || props.disabled || submitting.value) return;
  submitted.value = false; lastScore.value = null; passed.value = false; remediation.value = []; errorMessage.value = '';
  initializeQuestions(); await nextTick();
  // The first radio/text field remains a standard keyboard control.
  document.getElementsByName(`${instanceId}-question-0`)[0]?.focus();
  if (displayQuestions.value[0]?.type === 'text') document.getElementById(`${instanceId}-answer-0`)?.focus();
}
watch(() => [props.moduleId, props.content, props.initialResult], () => {
  stateVersion++; submitting.value = false;
  submitted.value = false; lastScore.value = null; passed.value = false; remediation.value = [];
  serverRetakesAllowed.value = true; attemptCount.value = null; maxAttempts.value = null; minimumScore.value = null; errorMessage.value = '';
  initializeQuestions();
  if (props.initialResult) { try { applyResult(props.initialResult); } catch { errorMessage.value = 'The saved assessment result is unavailable. Reload the training to try again.'; } }
}, { immediate: true });
onBeforeUnmount(() => { stateVersion++; });
</script>

<style scoped>
.quiz-container{width:100%;color:var(--text-primary,#1c3328);font-family:inherit}.quiz-header{margin-bottom:24px}.quiz-header h3{font-size:24px;letter-spacing:-.03em;margin:6px 0 10px}.quiz-header p{line-height:1.65}.assessment-label{font-size:11px;text-transform:uppercase;letter-spacing:.13em;font-weight:750;color:var(--primary,#294f40);margin:0}.assessment-rules{font-size:13px;color:var(--text-secondary,#55665d);margin:8px 0}.quiz-form{max-width:820px}.question-item{padding:18px 20px 20px;margin:0 0 22px;border:1px solid var(--border,#d8e0db);border-radius:12px;min-width:0;background:var(--bg,#fff)}.question-item legend{padding:0 6px;max-width:100%}.question-number{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.09em;font-weight:700;color:var(--text-secondary,#52655b);margin-bottom:7px}.question-text{display:block;font-size:17px;font-weight:650;line-height:1.55;max-width:680px}.question-type{font-size:12px;color:var(--text-secondary,#52655b);margin:2px 0 14px}.options{display:flex;flex-direction:column;gap:8px}.option-label{display:flex;align-items:flex-start;gap:11px;padding:13px 14px;border:1px solid var(--border,#d5ded7);border-radius:8px;background:var(--bg,#fff);cursor:pointer;line-height:1.55;font-size:14px}.option-label:hover{border-color:var(--primary,#294f40)}.option-label.selected{background:var(--bg-alt,#f1f5f1);border-color:var(--primary,#294f40)}.option-label input{margin-top:4px;accent-color:var(--primary,#294f40);flex-shrink:0}.text-answer textarea{box-sizing:border-box;width:100%;padding:12px;border:1px solid var(--border,#ccd8ce);border-radius:8px;font:inherit;background:var(--bg,#fff);color:inherit}.quiz-actions{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.quiz-actions p{font-size:13px;color:var(--text-secondary,#52655b)}.quiz-button{font:inherit;font-size:14px;font-weight:650;padding:12px 18px;border-radius:8px;border:1px solid var(--border,#c5d2c8);background:var(--bg,#fff);color:inherit;cursor:pointer;min-height:44px}.quiz-button.primary{background:var(--primary,#294f40);border-color:var(--primary,#294f40);color:white}.quiz-button:disabled{opacity:.55;cursor:wait}button:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #b55d42;outline-offset:3px}.quiz-error{padding:17px 18px;background:var(--bg-alt,#fff2ec);border:1px solid #be775f;border-left:4px solid #a94e34;border-radius:8px;margin:0 0 20px;color:var(--text-primary,#652d1e);scroll-margin-top:20px}.quiz-error p{font-size:14px;line-height:1.6;margin:7px 0 12px}.quiz-result{padding:28px;background:var(--bg-alt,#f3f6f2);border:1px solid var(--border,#d8e0db);border-radius:12px}.result-badge{display:inline-flex;padding:7px 10px;border-radius:6px;font-size:12px;font-weight:700}.result-badge.passed{background:#dbeee0;color:#1b5334}.result-badge.failed{background:#f7e5d9;color:#7c3f23}.score{font-size:46px;letter-spacing:-.05em;margin:12px 0 0}.score span{font-size:24px}.minimum-score,.attempt-meta,.muted{color:var(--text-secondary,#52655b);font-size:13px;line-height:1.7}.minimum-score{margin:0}.remediation-panel{margin:24px 0;padding-top:20px;border-top:1px solid var(--border,#d5ded7)}.remediation-panel h4{font-size:16px;margin:0 0 16px}.remediation-item{margin-bottom:18px}.remediation-item h5{font-size:14px;line-height:1.6;margin:0 0 7px}.remediation-item p,.remediation-html{font-size:14px;line-height:1.75;margin:0}.quiz-disabled{padding:20px;background:var(--bg-alt,#f3f6f2);border-radius:8px;line-height:1.7}.sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}@media(max-width:600px){.question-item{padding:12px}.question-text{font-size:16px}.quiz-result{padding:20px}.quiz-actions{align-items:stretch;flex-direction:column}.quiz-actions p{margin:0}}
</style>
