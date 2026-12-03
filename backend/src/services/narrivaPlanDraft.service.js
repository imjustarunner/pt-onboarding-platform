import { TREATMENT_PLAN_PATHWAYS } from '../../../frontend/src/utils/treatmentPlanPathway.js';
import { normalizeTreatmentPlanDiagnoses } from './treatmentPlanPrecedence.service.js';
import { clinicalNoteModelOptions } from '../config/clinicalNoteModel.js';
import { callGeminiText } from './geminiText.service.js';
import { anonymousObjective, clinicalThemes, safeScale } from './treatmentPlanAiContext.service.js';
import { scaleAnchorLabels } from './treatmentPlanObjectiveNormalize.service.js';

const bounded = (value, limit) => String(value || '').trim().slice(0, limit);
const planError = message => Object.assign(new Error(message), {status:400, code:'PLAN_DRAFT_REVIEW_REQUIRED'});
const months = value => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 36 ? Number(value) : null;
function date(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10)===value ? value : null;
}
const pair = (current, target) => Number.isInteger(current) && Number.isInteger(target) && current !== target;
const interventionText = value => bounded(value,500)
  .replace(/(?:\s*[·;|]\s*|\s+|^)(?:estimated|projected) completion(?: date)?\s*[:–-].*$/i,'').trim();
const reviewState = value => ['pending', 'accepted', 'edited'].includes(value) ? value : null;
const withoutReviewPreamble = value => String(value || '').replace(/^\s*(?:clinician[- ]reviewable priority|conditional on clinician review)\s*[:–—-]\s*/i, '').trim();

export function normalizeNarrivaPlanDraft(input, { finalize = false, importedReview = false } = {}) {
  if (!input || !Array.isArray(input.goals) || input.goals.length > 20) throw planError('Enter up to 20 treatment goals.');
  if (input.goals.some(goal => !goal || !Array.isArray(goal.objectives) || goal.objectives.length > 20)) {
    throw planError('Enter up to 20 objectives per goal.');
  }
  const effectiveDate = date(input.effectiveDate);
  const draft = {
    effectiveDate,
    assessmentFirst: input.assessmentFirst === true,
    diagnosisDeferralReason: bounded(input.diagnosisDeferralReason, 4000),
    planAidId: TREATMENT_PLAN_PATHWAYS.find(pathway => pathway.id === input.planAidId)?.id,
    manualOnly: input.manualOnly === true,
    aiContentUsed: input.aiContentUsed === true,
    dischargeNeedsReview: input.dischargeNeedsReview === true,
    dischargeReviewDeferred: input.dischargeReviewDeferred === true,
    presentingProblem: bounded(input.presentingProblem, 16000),
    // Preserve the original imported narrative when the reviewed draft is saved.
    prescribedFrequency: String(input.prescribedFrequency || '').trim(),
    dischargePlan: bounded(input.dischargePlan, 16000),
    diagnosticJustification: bounded(input.diagnosticJustification, 16000),
    legacyDiagnosisNarrative: bounded(input.legacyDiagnosisNarrative, 16000),
    diagnoses: normalizeTreatmentPlanDiagnoses(input.diagnoses).slice(0, 20),
    goals: input.goals.map((goal, gi) => ({
      goalIndex: gi + 1, goalText: bounded(goal.goalText, 6000), durationMonths: months(goal.durationMonths),
      projectedCompletion: date(goal.projectedCompletion), reviewStatus: reviewState(goal.reviewStatus),
      objectives: goal.objectives.map((objective, oi) => {
        if (!objective) throw planError('Each objective must include its plan details.');
        const scaleExemption = bounded(objective.scaleExemption, 230);
        const skipScale=objective.skipScale===true || !!scaleExemption;
        const current = skipScale ? null : safeScale(objective.scaleCurrent);
        const target = skipScale ? null : safeScale(objective.scaleTarget);
        return {
          objectiveIndex: oi + 1, objectiveText: bounded(objective.objectiveText, 6000),
          durationMonths: months(objective.durationMonths), projectedCompletion:date(objective.projectedCompletion),
          skipScale, scaleExemption, scaleCurrent: current, scaleTarget: target,
          scaleDirection: !skipScale && ['increase', 'decrease'].includes(objective.scaleDirection) ? objective.scaleDirection : null,
          measurementMethod: skipScale ? `Alternate measure: ${scaleExemption}`.trim() : (pair(current,target) ? '1–10 scale (client self-report)' : null),
          interventions: [...new Set((Array.isArray(objective.interventions) ? objective.interventions : []).slice(0,30).map(interventionText).filter(Boolean))],
          kioskPrompt: skipScale ? null : bounded(objective.kioskPrompt,500) || null,
          kioskPromptOther: skipScale ? null : bounded(objective.kioskPromptOther,500) || null,
          reviewStatus: reviewState(objective.reviewStatus)
        };
      })
    }))
  };
  if (finalize) {
    validateNarrivaPlan(draft, importedReview);
    for (const goal of draft.goals) goal.projectedCompletion=goal.objectives.map(o=>o.projectedCompletion).sort().at(-1);
  }
  return draft;
}

function validateNarrivaPlan(draft, importedReview) {
  if (!draft.effectiveDate) throw planError('Choose an effective date.');
  if (!draft.presentingProblem) throw planError('Enter the presenting problem.');
  if (!draft.diagnoses.length && !draft.assessmentFirst) throw planError('Select a diagnosis or documented reason for the encounter.');
  if (draft.assessmentFirst && !draft.diagnoses.length && !draft.diagnosisDeferralReason) {
    throw planError('Document the reason for deferring diagnosis and the assessment still needed.');
  }
  const missingJustification = draft.diagnoses.find(diagnosis => !diagnosis.justification);
  if (missingJustification) throw planError(`Enter clinical justification for ${missingJustification.icd10Code}.`);

  if (!draft.prescribedFrequency) throw planError('Select or enter the prescribed frequency.');
  if (!draft.dischargePlan) throw planError('Enter the discharge criteria.');

  if ((importedReview || draft.assessmentFirst) && !draft.goals.length) throw planError('Add a treatment goal.');
  const needsReview = status => status === 'pending' || (importedReview && !['accepted', 'edited'].includes(status));
  let scaledObjectives = 0;
  for (const goal of draft.goals) {
    const index = goal.goalIndex;
    if (!goal.goalText || !goal.objectives.length) throw planError(`Enter goal ${index} and at least one objective.`);
    if (needsReview(goal.reviewStatus)) throw planError(`Accept, edit, or remove goal ${index}.`);
    for (const objective of goal.objectives) {
      const label = `Objective ${index}.${objective.objectiveIndex}`;
      if (!objective.objectiveText) throw planError(`${label} needs a statement.`);
      if (!objective.projectedCompletion || objective.projectedCompletion < draft.effectiveDate) throw planError(`${label} needs a target date on or after the effective date.`);
      if (needsReview(objective.reviewStatus)) throw planError(`Accept, edit, or remove ${label.toLowerCase()}.`);
      if (importedReview && objective.objectiveIndex === 1 && objective.skipScale) throw planError(`${label} requires a 1–10 scale.`);
      if (objective.skipScale) {
        if (draft.assessmentFirst && !objective.scaleExemption) throw planError(`${label} needs a way to measure completion.`);
        continue;
      }
      if (!pair(objective.scaleCurrent, objective.scaleTarget)) throw planError(`${label} needs different baseline and target scores from 1 to 10.`);
      const direction = objective.scaleCurrent < objective.scaleTarget ? 'increase' : 'decrease';
      if (objective.scaleDirection !== direction) throw planError(`${label} needs a direction that matches the baseline and target.`);
      scaledObjectives++;
    }
  }
  if (!importedReview && !draft.assessmentFirst && scaledObjectives < 2) throw planError('Keep at least two objectives with a 1–10 scale.');
}

export async function suggestNarrivaPlanDraft({ input, includeOther = false, completePlan = false, revision = '', intakeEvidence = '', writingGuidance = '', action = '', generate = callGeminiText }) {
  const draft = normalizeNarrivaPlanDraft(input);
  if (completePlan && ![intakeEvidence, draft.presentingProblem, revision, ...draft.goals.map(g => g.goalText)].some(text => String(text || '').trim())) {
    throw planError('Enter the presenting concerns or review an intake before asking Narriva to draft goals.');
  }
  if (completePlan) {
    while (draft.goals.length < (draft.assessmentFirst ? 1 : 3)) draft.goals.push({ goalText:'', objectives:[] });
    const alreadyScaled = draft.goals.flatMap(goal => goal.objectives).filter(objective => !objective.skipScale).length;
    let scalesToAdd = Math.max(0, 2 - alreadyScaled);
    for (const goal of draft.goals) {
      if (!goal.objectives.length) goal.objectives.push({ objectiveText: '', interventions: [], skipScale: draft.assessmentFirst || scalesToAdd-- <= 0 });
    }
  }
  const revisionThemes = clinicalThemes(revision);
  const requestedDurationMonths = months(revision.match(/\b(\d{1,2})\s+months?\b/i)?.[1]);
  const weeklyFrequency = /\b(?:(at least|at most|up to)\s+)?([1-7])\s+(school days?|days?|times?)\s+(?:per|each|a)\s+week\b/i;
  const requestedWeeklyFrequency = revision.match(weeklyFrequency);
  const requestedTarget=safeScale(revision.match(/\btarget(?: score| rating)?\s*(?:to|of|at|=|:)?\s*(10|[1-9])\b/i)?.[1]);
  const requestedMeasurement = {
    target:requestedTarget,
    durationMonths: requestedDurationMonths,
    weeklyFrequency: requestedWeeklyFrequency ? {
      qualifier: requestedWeeklyFrequency[1]?.toLowerCase() || null,
      count: Number(requestedWeeklyFrequency[2]),
      unit: requestedWeeklyFrequency[3].toLowerCase()
    } : null
  };
  if (action === 'rewrite_plan') {
    for (const goal of draft.goals) {
      if (!goal.objectives.length) goal.objectives.push({ objectiveText: '', interventions: [] });
    }
  }
  const goals = draft.goals.map((goal, gi) => ({
    ref: String(gi + 1), themes: clinicalThemes(goal.goalText),
    needsTitle: !goal.goalText || ['update_goal', 'rewrite_plan'].includes(action)
  }));
  const objectives = draft.goals.flatMap((goal, gi) => goal.objectives.map((objective, oi) => ({
    ...anonymousObjective(objective,`${gi+1}.${oi+1}`),
    goalThemes: clinicalThemes(goal.goalText),
    interventionThemes: clinicalThemes(objective.interventions.join(' ')),
    durationMonths: objective.durationMonths || goal.durationMonths,
    alternateMeasure: objective.skipScale === true,
    includeOther, needsObjective: !objective.objectiveText
  })));
  if (!objectives.length || objectives.length > 30) throw planError('Add 1–30 objectives, or use the rewrite on a single objective.');
  const diagnosisContext = action === 'rewrite_plan' ? draft.diagnoses.map(diagnosis => ({
    code: diagnosis.icd10Code,
    themes: clinicalThemes([diagnosis.description, diagnosis.justification].join(' '))
  })) : [];
  const result = await generate({
    prompt: `${writingGuidance}

For this response, prepare suggestions for an outpatient treatment plan using the anonymous themes below. For an assessment-first plan, propose measurable ways to gather missing information and reassess the documented concern. Do not choose a diagnostic code or assert completed services. Return exactly one entry for every supplied objective ref. Use the supplied goal refs to write a distinct, clinically appropriate goal title wherever needsTitle is true. Write each statement directly as clinical plan text. Omit boilerplate about clinician review or draft status. Do not assert new clinical facts. Keep the stated measurement choice for every objective. Apply the clinician’s revision themes where they support the documented plan. When adding a goal, write the goal and its objectives about the requested revision themes. Use existing plan and intake themes only as supporting context for that requested focus. In a targeted objective revision, use the requested measurement, including its qualifier, count and unit, and the requested duration wherever supplied. Use digits and state weekly frequency as “per week”. Preserve clinical intent and rewrite each objective into a concise, observable action with a specific frequency, measurable success criterion, and timeframe. Draft a revised objective instead of repeating the input’s measurement. For a full-plan rewrite, connect revised goals and objectives to the presenting problem and documented diagnosis themes, and align discharge criteria with the revised objectives. Preserve documented scores and use no invented facts. Suggest linked interventions without dates/durations, a duration of 1–36 months per objective, and a natural client 1–10 question with concrete anchors. Add a third-person question only when includeOther is true. When alternateMeasure is true, preserve it and omit numeric scales and questions. Never supply a baseline or imply an observed score, symptom, diagnosis, or response that was not provided. Return only JSON {"goals":[{"ref":"3","goalText":"..."}],"objectives":[{"ref":"1.1","objectiveText":"...","target":8,"durationMonths":3,"interventions":["..."],"clientQuestion":"...","otherQuestion":"..."}],"dischargePlan":"short measurable criteria and discharge planning"}.
${JSON.stringify({ action, assessmentFirst: draft.assessmentFirst, goals, objectives, presentingThemes: clinicalThemes(draft.presentingProblem), intakeThemes: clinicalThemes(intakeEvidence), diagnosisContext, revisionThemes, requestedMeasurement })}`,
    ...clinicalNoteModelOptions(), vertexOnly:true, sensitive:true, temperature:0.2, maxOutputTokens:8192, jsonMode:true
  });
  let proposed;
  try { proposed = JSON.parse(String(result?.text || '').trim().replace(/^```(?:json)?\s*|\s*```$/g,'')); }
  catch { throw Object.assign(new Error('Narriva returned an unreadable plan suggestion. Retry or continue editing manually.'),{status:502}); }
  const proposals = new Map((Array.isArray(proposed?.objectives) ? proposed.objectives : []).filter(item=>item?.ref).map(item=>[String(item.ref),item]));
  if (![...proposals.keys()].some(ref=>objectives.some(objective=>objective.ref===ref))) {
    throw Object.assign(new Error('Narriva did not return a suggestion for these objectives.'),{status:502});
  }
  if (action === 'update_objective' && requestedWeeklyFrequency) {
    const updated = String(proposals.get(objectives[0].ref)?.objectiveText || '').match(weeklyFrequency);
    const measurement = match => match?.slice(1, 4).map(value => (value || '').toLowerCase().replace(/s$/, '')).join(' ');
    if (measurement(updated) !== measurement(requestedWeeklyFrequency)) {
      throw Object.assign(new Error('Narriva did not include the requested weekly frequency. Retry or edit the objective directly.'), { status: 502 });
    }
  }
  const proposedGoals = new Map((Array.isArray(proposed?.goals) ? proposed.goals : []).filter(item=>item?.ref).map(item=>[String(item.ref),item]));
  if (action === 'add_goal' && revisionThemes.includes('peer relationships')) {
    const title = proposedGoals.get(goals[0].ref)?.goalText;
    if (!clinicalThemes(title).includes('peer relationships')) {
      throw Object.assign(new Error('Narriva did not return a goal about peer relationships. Retry or add the goal directly.'), { status: 502 });
    }
  }
  return {
    goals: goals.filter(goal=>goal.needsTitle).map(goal=>({
      ref:goal.ref,
      goalText:withoutReviewPreamble(bounded(proposedGoals.get(goal.ref)?.goalText,6000))
        || (!action && draft.goals[Number(goal.ref)-1].objectives[0]?.objectiveText
          ? 'Build skills for the treatment priority described in the objective'
          : (action ? '' : revisionThemes[0] ? `Build skills for ${revisionThemes[0]}` : 'Practice a strategy for a treatment priority agreed with the client'))
    })),
    objectives: objectives.map(objective => {
      const draftSuggestion = proposals.get(objective.ref);
      if (!draftSuggestion && !objective.needsObjective && !completePlan) return {ref:objective.ref};
      const duration = (action ? requestedDurationMonths : null)
        || objective.durationMonths || months(draftSuggestion?.durationMonths) || 3;
      const suggestion = completePlan && objective.needsObjective && !bounded(draftSuggestion?.objectiveText,6000) ? {
        objectiveText: `Practice a skill for the agreed treatment priority each week over the next ${duration} months and review progress at follow-up.`,
        target: 8
      } : draftSuggestion || {};
      const suggestedTarget = safeScale(suggestion.target);
      const target = objective.alternateMeasure ? null : (action ? requestedTarget : null) ?? objective.target ??
        (Number.isInteger(suggestedTarget) && suggestedTarget !== objective.current ? suggestedTarget : objective.current === 8 ? 9 : 8);
      const anchors = scaleAnchorLabels(objective.themes.join(' '), objective.current != null && target < objective.current ? 'decrease' : 'increase');
      return {
        ref: objective.ref, objectiveText:withoutReviewPreamble(bounded(suggestion.objectiveText,6000)), target,
        skipScale: objective.alternateMeasure,
        durationMonths: duration,
        interventions: (Array.isArray(suggestion.interventions) ? suggestion.interventions : []).slice(0,12).map(interventionText).filter(Boolean),
        clientQuestion: objective.alternateMeasure ? '' : bounded(suggestion.clientQuestion,400) || `Where are you today on this objective from 1 (${anchors.one}) to 10 (${anchors.ten})?`,
        otherQuestion: objective.alternateMeasure || !objective.includeOther ? '' : bounded(suggestion.otherQuestion,400)
      };
    }),
    dischargePlan: withoutReviewPreamble(bounded(proposed.dischargePlan,16000))
  };
}
