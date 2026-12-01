/**
 * CSNoteBuild — Colorado Service Documentation Standards step-by-step pathway.
 * Serializes structured answers into clinician input for Gemini narrative generation.
 */

import { CLINICAL_INTERVENTION_SEED } from '../config/clinicalInterventionSeed.js';
import { MSE_DOMAIN_DEFS } from './noteAidMseCatalog.js';

export const CS_DEFAULT_INTERVENTIONS = [
  ...CLINICAL_INTERVENTION_SEED,
  'Anxiety Management',
  'Emotional Regulation',
  'Behavioral Activation',
  'Motivational Interviewing',
  'Caregiver Coaching'
];

export const CS_INTERVENTION_USE_OPTIONS = [
  'Modeled / demonstrated skill',
  'Guided practice in session',
  'Discussed / processed verbally',
  'Role-play / rehearsal',
  'Assigned between-session practice',
  'Collaborative problem-solving'
];

export const CS_CLIENT_RESPONSE_OPTIONS = [
  'Actively Engaged',
  'Generally Engaged',
  'Needed Prompting',
  'Minimally Engaged',
  'Resistant'
];

export const CS_AFFECT_AREAS = [
  'School / Academic',
  'Home / Family',
  'Relationships / Peers',
  'Daily functioning',
  'Behavior / Impulsivity',
  'Self-care',
  'Safety / Risk',
  'Mood / Anxiety'
];

export const CS_DEFAULT_SYMPTOMS = [
  'Anxiety',
  'Depressed mood',
  'Difficulty concentrating',
  'Irritability',
  'Sleep disturbance',
  'Avoidance',
  'Restlessness',
  'Social withdrawal',
  'Anger outbursts',
  'Low motivation'
];

export const CS_PROGRESS_RATINGS = [
  'Improved',
  'Some Progress',
  'No Change',
  'Worsened',
  'Not Addressed Today'
];

export const CS_MSE_FIELDS = MSE_DOMAIN_DEFS.map(def => {
  const words = def.key.match(/[A-Za-z0-9]+/g) || [];
  const key = def.key === 'Attention and Concentration' ? 'attention'
    : def.key === 'Cognition / Fund of Knowledge' ? 'cognition'
      : words.map((word,index) => index ? word[0].toUpperCase()+word.slice(1) : word.toLowerCase()).join('');
  return { key, label:def.label, domainKey:def.key, options:def.options, allNormalLabel:def.allNormalLabel };
});

export const CS_MSE_DEFAULTS = Object.fromEntries(CS_MSE_FIELDS.map(field => [field.key, '']));

export function createEmptyCsNoteBuildState() {
  return {
    startTime: '',
    endTime: '',
    startConfirmed: false,
    endConfirmed: false,
    participantsMode: 'Client Only',
    participantsDetail: '',
    participantsConfirmed: false,
    sessionFocus: '',
    interventionsProposed: [],
    interventionsSelected: [],
    interventionsCustom: '',
    interventionUse: [],
    interventionUseMore: '',
    clientResponse: '',
    clientResponseMore: '',
    symptomsSelected: [],
    affectAreas: [],
    medicalNecessityNarrative: '',
    mse: { ...CS_MSE_DEFAULTS },
    riskLevel: '',
    riskDetails: '',
    goalProgress: {}, // goalId -> { rating, note }
    telehealthRequired: false,
    telehealthVerification: '',
    planProposed: '',
    planEdited: '',
    planAccepted: false
  };
}

export function csContactMinutes(startTime, endTime) {
  if (!startTime || !endTime) return null;
  const [sh, sm] = String(startTime).split(':').map(Number);
  const [eh, em] = String(endTime).split(':').map(Number);
  if (![sh, sm, eh, em].every((n) => Number.isFinite(n))) return null;
  let mins = eh * 60 + em - (sh * 60 + sm);
  if (mins < 0) mins += 24 * 60;
  return mins;
}

/**
 * Build structured clinician input for CSNoteBuild generate.
 */
export function serializeCsNoteBuildForGenerate(state, {
  dateOfService = '',
  serviceCode = '',
  locationLabel = '',
  clientInitials = '',
  isTelehealth = false,
  skipMse = false
} = {}) {
  const s = state || createEmptyCsNoteBuildState();
  const mins = csContactMinutes(s.startTime, s.endTime);
  const lines = [
    'CSNoteBuild structured session answers (Colorado Service Documentation Standards).',
    'Write a complete clinical progress note narrative that covers every required area below.',
    'Do NOT use SOAP headers. Use these section titles exactly:',
    'Session Details:',
    'Focus of Session:',
    'Interventions:',
    'Client Response / Benefit:',
    'Medical Necessity:',
    'Mental Status / Risk:',
    'Treatment Plan Progress:',
    'Telehealth:',
    'Plan for Next Service:',
    '',
    `Date of Service: ${dateOfService || '—'}`,
    `Service code: ${serviceCode || '—'}`,
    `Place of service / setting: ${locationLabel || '—'}`,
    'Participant role: Client',
    `Start time: ${s.startTime || '—'}`,
    `End time: ${s.endTime || '—'}`,
    `Total contact time (minutes): ${mins != null ? mins : '—'}`,
    `Participants: ${s.participantsMode}${s.participantsDetail ? ` — ${s.participantsDetail}` : ''}`,
    '',
    `Focus of today's session:\n${s.sessionFocus || '(not provided)'}`,
    '',
    `Interventions selected: ${(s.interventionsSelected || []).join(', ') || '(none)'}${s.interventionsCustom ? `; custom: ${s.interventionsCustom}` : ''}`,
    `How interventions were used: ${(s.interventionUse || []).join(', ') || '(not selected)'}`,
    s.interventionUseMore ? `Intervention use details:\n${s.interventionUseMore}` : '',
    '',
    `Client response / engagement: ${s.clientResponse || '(not selected)'}`,
    s.clientResponseMore ? `Client response details:\n${s.clientResponseMore}` : '',
    '',
    `Symptoms / clinical needs addressed today: ${(s.symptomsSelected || []).join(', ') || '(none selected)'}`,
    `Current functional impact areas: ${(s.affectAreas || []).join(', ') || '(none selected)'}`,
    `Medical necessity narrative:\n${s.medicalNecessityNarrative || '(not provided)'}`,
    ''
  ];

  if (skipMse) {
    lines.push('Mental Status Exam: Not applicable for this service code — omit MSE.');
    lines.push('Risk / safety: Not required for this service code unless clinician provided safety content above.');
  } else {
    lines.push('Mental Status Exam:');
    lines.push(...Object.entries(s.mse || {}).map(([k, v]) => `- ${k}: ${v}`));
    lines.push(`Risk / safety: ${s.riskLevel || '—'}`);
    if (s.riskDetails) lines.push(`Risk details:\n${s.riskDetails}`);
  }

  lines.push('');
  lines.push('Treatment plan progress ratings:');

  const gp = s.goalProgress || {};
  const goalEntries = Object.entries(gp);
  if (!goalEntries.length) {
    lines.push('(no goal ratings provided)');
  } else {
    for (const [id, row] of goalEntries) {
      lines.push(
        `- [${id}] ${row?.goalText || 'Goal'}: ${row?.rating || '—'}${row?.note ? ` — ${row.note}` : ''}`
      );
      if (Array.isArray(row?.objectives)) {
        for (const o of row.objectives) {
          lines.push(
            `  · O${o.objectiveIndex || ''}: ${o.objectiveText || ''} → ${o.rating || '—'}${o.note ? ` (${o.note})` : ''}`
          );
        }
      }
    }
  }

  lines.push('');
  if (isTelehealth || s.telehealthRequired) {
    lines.push(`Telehealth verification:\n${s.telehealthVerification || '(required — not completed)'}`);
  } else {
    lines.push('Telehealth: Not a telehealth session.');
  }

  lines.push('');
  lines.push(
    `Plan for next service (provider-confirmed):\n${s.planEdited || s.planProposed || '(generate a clinically appropriate follow-up plan)'}`
  );

  return lines.filter((l) => l !== '').join('\n').slice(0, 12000);
}

export function csNoteBuildCompletionCount(state, { isTelehealth = false, goalIds = [], objectivesComplete = null, skipMse = false, clientPresent = true } = {}) {
  const s = state || createEmptyCsNoteBuildState();
  const checks = [
    !!s.startConfirmed && !!s.startTime,
    !!s.endConfirmed && !!s.endTime,
    !!s.participantsConfirmed,
    !!String(s.sessionFocus || '').trim(),
    (s.interventionsSelected || []).length > 0 || !!String(s.interventionsCustom || '').trim(),
    (s.interventionUse || []).length > 0 || !!String(s.interventionUseMore || '').trim(),
    !clientPresent || !!s.clientResponse,
    (s.symptomsSelected || []).length > 0 && !!String(s.medicalNecessityNarrative || '').trim(),
    skipMse ? true : (!!s.mse?.mood && !!s.riskLevel),
    objectivesComplete ?? goalIds.every((id) => s.goalProgress?.[id]?.rating),
    isTelehealth ? !!String(s.telehealthVerification || '').trim() : true,
    !!(s.planAccepted || String(s.planEdited || s.planProposed || '').trim())
  ];
  const done = checks.filter(Boolean).length;
  const prompts = [
    'Confirm the start time.', 'Confirm the end time.', 'Confirm who participated.',
    'Describe the session focus.', 'Choose or describe an intervention.', 'Describe how the intervention was used.',
    'Record the client’s response.', 'Select symptoms and describe medical necessity.', 'Record mood and the assessed risk level.',
    'Review progress on the treatment objectives.', 'Complete telehealth verification.', 'Review the next-session plan.'
  ];
  return { done, total: checks.length, complete: done === checks.length, firstMissing: prompts[checks.indexOf(false)] || '' };
}
