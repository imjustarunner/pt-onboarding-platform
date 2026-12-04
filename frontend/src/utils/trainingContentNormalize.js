/**
 * Normalize AI-generated or API quiz/page shapes for QuizBuilder and ModuleView.
 * Block-type helpers live in trainingBlockTypes.js — re-exported here for convenience.
 */
export {
  normalizeContentType,
  apiRowToBlock,
  blockToApiPayload,
  PHASE1_BLOCK_LIBRARY,
  blockTypeLabel,
  defaultBlockData,
  defaultBlockSettings
} from './trainingBlockTypes.js';

export function normalizeQuizDataForEditor(quizData = {}) {
  const data = {
    ...quizData,
    title: quizData.title || '',
    description: quizData.description || '',
    minimumScore: Object.prototype.hasOwnProperty.call(quizData, 'minimumScore') ? quizData.minimumScore : 80,
    allowRetake: quizData.allowRetake !== false,
    randomizeAnswers: quizData.randomizeAnswers || false,
    questions: []
  };

  let qId = 0;
  let oId = 0;
  const questionsIn = Array.isArray(quizData.questions) ? quizData.questions : [];

  data.questions = questionsIn.map((q) => {
    const type = ['multiple_choice', 'true_false', 'text'].includes(q?.type) ? q.type : 'multiple_choice';
    const question = {
      ...q,
      id: q?.id || `q-${qId++}`,
      question: String(q?.question || '').trim(),
      type,
      correctAnswer: q?.correctAnswer ?? ''
    };

    if (type === 'multiple_choice') {
      const optionTexts = (Array.isArray(q?.options) ? q.options : [])
        .map((o) => (typeof o === 'string' ? o : o?.text || ''))
        .map((s) => String(s).trim())
        .filter(Boolean);
      while (optionTexts.length < 2) {
        optionTexts.push(`Option ${optionTexts.length + 1}`);
      }
      let correctText = optionTexts[0];
      const ca = q?.correctAnswer;
      if (typeof ca === 'number' || (typeof ca === 'string' && /^\d+$/.test(ca))) {
        const idx = Number.parseInt(ca, 10);
        if (optionTexts[idx]) correctText = optionTexts[idx];
      } else if (typeof ca === 'string' && ca.trim()) {
        const match = optionTexts.find((o) => o.toLowerCase() === ca.toLowerCase());
        correctText = match || ca;
      }
      const reordered = [correctText, ...optionTexts.filter((o) => o !== correctText)];
      question.options = reordered.map((text) => ({ id: `opt-${oId++}`, text }));
      question.correctAnswer = reordered[0];
    }

    return question;
  });

  return data;
}

/**
 * Learner playback preserves authored order and assessment settings. The editor
 * has a legacy first-answer convention; it must never normalize learner data.
 * Correct-answer keys are not needed for rendering or submission. The backend
 * remains the authority for grading. Existing API transport still needs its
 * separate server-side answer-key filtering upgrade (see inspection report).
 */
export function normalizeQuizDataForLearner(quizData = {}) {
  const data = quizData && typeof quizData === 'object' ? quizData : {};
  return {
    ...data,
    title: data.title || '',
    description: data.description || '',
    allowRetake: data.allowRetake !== false,
    randomizeAnswers: data.randomizeAnswers === true,
    questions: (Array.isArray(data.questions) ? data.questions : []).map((question, index) => {
      const { correctAnswer, ...q } = question || {};
      const type = ['multiple_choice', 'true_false', 'text'].includes(q.type) ? q.type : 'multiple_choice';
      return {
        ...q,
        id: q.id || `q-${index}`,
        type,
        question: String(q.question ?? q.question_text ?? '').trim(),
        ...(type === 'multiple_choice' ? { options: (Array.isArray(q.options) ? q.options : []).map(optionDisplayText) } : {})
      };
    })
  };
}

export function optionDisplayText(opt) {
  if (opt == null) return '';
  if (typeof opt === 'string') return opt;
  if (typeof opt === 'object') return String(opt.text ?? opt.label ?? '').trim();
  return String(opt);
}

export function parseModuleContentData(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && raw !== null) return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }
  return {};
}

export function isIntroTextContent(data) {
  const d = data || {};
  if (d.fileUrl || d.prompt || d.formUrl) return false;
  const body = String(d.content || d.textContent || '').trim();
  if (body) return false;
  return Boolean(String(d.title || '').trim() || String(d.description || '').trim());
}

export function getTextBodyHtml(data) {
  const d = data || {};
  return String(d.content || d.textContent || '').trim();
}

export function isQuizOptionCorrect(question, option, optionIndex) {
  const optText = typeof option === 'object' ? option?.text ?? option : option;
  const ca = question?.correctAnswer;
  if (ca === optionIndex || ca === String(optionIndex)) return true;
  if (typeof ca === 'string' && optText != null) {
    return String(ca).trim().toLowerCase() === String(optText).trim().toLowerCase();
  }
  return false;
}
