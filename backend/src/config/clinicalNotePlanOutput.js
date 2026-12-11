import { DEFAULT_CLINICAL_NOTE_MODEL } from './clinicalNoteModel.js';
import { CLINICAL_INTERVENTION_SEED } from './clinicalInterventionSeed.js';
import { TREATMENT_PLAN_TIMEFRAME_INSTRUCTIONS } from './treatmentPlanTimeframe.js';

/**
 * Shared Documentation Hub output contracts.
 *
 * Progress notes (90837, H0004, family, H2014, …) share one SOIP panel pipeline:
 * Subjective / Objective / Interventions / Plan — same copy UX, different tone/directions.
 *
 * Treatment plans share one Goal/Objective/Projected Time/Discharge structure with
 * mandatory 1–10 scales (same form/function as paste-import review).
 *
 * Updating these constants applies to every Documentation Hub consumer (generate API, Session
 * Recording, Quick View) because tools load through applySharedNoteAidToolContracts().
 */

export const INTAKE_SECTION_TITLES = [
  "Objective Content",
  "Identification",
  "Presenting Problem",
  "History of Present Illness",
  "Psychiatric History",
  "Trauma History",
  "Family Psychiatric History",
  "Substance Use History",
  "Medical History",
  "Current Medications",
  "Family History",
  "Social History",
  "Spiritual/Cultural Factors",
  "Developmental History",
  "Educational / Occupational History",
  "Legal History",
  "SNAP",
  "Mental Status Examination",
  "Risk Assessment",
  "Diagnosis",
  "Diagnostic Justification",
  "Clinical Impressions",
  "Plan",
  "Treatment Recommendations"
];

export const TRANSCRIPT_FIDELITY_INSTRUCTIONS = [
  'The clinician transcript under "User input" is the source of truth.',
  'Retain the substance of what was said: names of topics, specific examples, quotes, sequence of discussion, affect, and actions the clinician documented. Distinguish completed, declined, discussed, historical, and planned interventions. Infer clinical techniques from specific actions, including sequences of dialogue across a full transcript. A provider does not need to name the technique. When several methods fit, describe the observable action and leave the more specific label for clinician review. A topic alone does not establish a treatment method.',
  'Do not compress a long transcript into two or three generic sentences. If the clinician provided many details, the note sections must be correspondingly detailed.',
  'Clinical language (required): rewrite the provided session content into professional clinical documentation language. Interpreting and clinically explaining what occurred—based only on the clinician input—is expected.',
  'Do not invent events, symptoms, diagnoses, interventions, quotes, ratings, or outcomes that are not supported by the clinician input. Clinical phrasing is not fabrication.',
  'Knowledge-base examples and guides teach phrasing, structure, and tone only. They must not replace, shrink, or overwrite the clinician transcript, and must not introduce facts absent from it.'
].join('\n');

/** Machine-enforced SOIP section contract (90837 / H0004 / family / H2014 / TPT). */
export const PROGRESS_NOTE_OUTPUT_INSTRUCTIONS = [
  'Return the progress note only—no preamble, title block, or closing commentary.',
  'Use these four SOIP section headers exactly, each on its own line, then the body on the following lines:',
  'Subjective:',
  'Objective:',
  'Interventions:',
  'Plan:',
  'After Plan, include a separate Medical Necessity: section when clinician-provided symptoms or functional impairment support the reason for this service. Omit unsupported findings.',
  'Long clinical titles are aliases only (they map to the same four copyable panels):',
  '"Symptom Description and Subjective Report" → Subjective,',
  '"Objective Content" → Objective,',
  '"Interventions Used" → Interventions.',
  'Interventions must be a single comma-separated list of interventions supported by the session content (no narrative paragraphs).',
  'Do not merge sections. Do not use one heading such as "Output" for the whole note.',
  TRANSCRIPT_FIDELITY_INSTRUCTIONS
].join('\n');

/**
 * H0023 / H0031 additional — Colorado Service Documentation Standards narrative.
 * Not SOAP/SOIP. One cohesive clinical paragraph (or short multi-sentence block).
 */
export const COLORADO_FREEFORM_PARAGRAPH_INSTRUCTIONS = [
  'Return documentation only—no preamble, title block, or SOAP/SOIP headers.',
  'Do NOT use Subjective / Objective / Interventions / Plan section headers.',
  'Write one cohesive clinical narrative paragraph (or a short multi-sentence block) that follows Colorado Service Documentation Standards:',
  'include setting/method/consent when provided, what occurred, presenting concerns in plain language,',
  'services/engagement activities performed, client/guardian response when known, and next steps.',
  'When supported by the clinician text, embed Z/R psychosocial codes inline with brief justification;',
  'do not invent DSM mental-health diagnoses.',
  'Bachelor’s-level neutral clinical language. Third person; refer to the person as "client".',
  TRANSCRIPT_FIDELITY_INSTRUCTIONS
].join('\n');

export const INTAKE_OUTPUT_INSTRUCTIONS = [
  'INTAKE OUTPUT CONTRACT (overrides conflicting outlines and conversational instructions above):',
  'Return the complete intake note first. Use every heading below exactly, each on its own line with a colon, followed by its narrative:',
  ...INTAKE_SECTION_TITLES.map((title) => `${title}:`),
  'Populate every section using all relevant clinician input and supplied history. Preserve the current mental status domains and risk findings when provided.',
  'Integrate completed enrollment answers and validated assessment responses into the relevant history, presenting problem, risk discussion and Clinical Impressions. Attribute reported findings and clinician observations separately; identify incomplete instruments and never diagnose from a screening total alone.',
  'Clinical Impressions must explain documented functional impairment and clinical reasoning. Treatment Recommendations must reflect the provider-supported level of care, expected service frequency and follow-up; if these were not assessed or specified, identify that limitation for provider review rather than inventing a disposition.',
  'Use professional third-person clinical prose appropriate to a diagnostic evaluation. Preserve uncertainty, relevant differential considerations and source limitations. Avoid boilerplate conclusions that the source does not support.',
  'For returning clients, distinguish historical findings from the current assessment; the clinician’s latest information and corrections take precedence over older pasted notes.',
  'Distinguish information not provided or not assessed from information the client declined to discuss. Never invent findings, denials, ratings, baseline scores, diagnoses, or consent.',
  'Include the rationale for a clinician-requested diagnostic reassessment and explain changes from prior diagnoses using only supported evidence.',
  'Do not replace the intake with SOAP sections or treatment-plan goals. Do not merge intake domains into Plan.',
  'Do not simulate a conversation, ask a closing question, or invent a provider response such as Yes.',
  TRANSCRIPT_FIDELITY_INSTRUCTIONS
].join('\n');

export const TREATMENT_PLAN_FOCUS_AND_INTERVENTIONS = [
  'For a new intake or re-intake plan, use the CURRENT intake assessment, revised diagnosis, presenting problem and clinician corrections as the source of truth. Previous chart plans and diagnoses are historical context only; do not carry forward outdated goals, targets or interventions when the diagnosis or therapy focus has changed.',
  'Reassess every goal and objective against the current formulation. Retain a prior objective only if it remains relevant and supported by current information. Never invent missing baseline ratings.',
  'After EVERY Objective N.M, emit a separate Interventions N.M: heading followed by one intervention name per line. Recommend interventions appropriate to that objective, current assessment, service line and provider scope; these are proposed treatment interventions for provider review, not claims that they were performed.',
  'Choose intervention names from this shared Documentation Hub catalog where applicable. Preserve clinician-specified additions. Do not copy the entire catalog or require the provider to paste a list:',
  CLINICAL_INTERVENTION_SEED.join('; ')
].join('\n');

const necessity90791 = 'For 90791, include a separate Medical Necessity: section when the supplied evidence documents symptoms, functional impact and the clinical reason for this service. Keep proposed follow-up in Treatment Recommendations. If evidence is insufficient, leave medical necessity for the clinician.';
export const INTAKE_PLAN_OUTPUT_INSTRUCTIONS = [
  INTAKE_OUTPUT_INSTRUCTIONS,
  necessity90791,
  'Only if the clinician explicitly requests a treatment plan in this submission, append it AFTER all intake sections.',
  'For that appended plan, use Goal 1:, Objective 1.1:, Interventions 1.1:, Projected Time to Completion 1: and additional numbered goals/objectives as clinically supported, ending with Discharge Plan:.',
  'Use SMART objectives with a 1–10 scale, baseline, target, anchor definitions, and measurement method when provided. Mark missing measurements for clinician assessment instead of inventing numbers.',
  TREATMENT_PLAN_TIMEFRAME_INSTRUCTIONS,
  TREATMENT_PLAN_FOCUS_AND_INTERVENTIONS
].join('\n');

/**
 * H0031 initial intake — same sectioning spirit as 90791, without DSM diagnoses.
 */
export const H0031_INTAKE_OUTPUT_INSTRUCTIONS = [
  'Return the H0031 intake note only—no preamble.',
  'Use the intake narrative sections below, omitting Mental Status Examination.',
  INTAKE_OUTPUT_INSTRUCTIONS.replace('Mental Status Examination:\n', '').replace('Preserve the current mental status domains and risk findings when provided.', 'Preserve risk findings when provided.'),
  'Fill every section from the clinician input when information is available; write "Not assessed / not provided" only when the source material truly lacks that domain.',
  'Diagnoses: include chart diagnoses when the clinician credential permits; otherwise prefer Z and R (social determinant) codes and do not invent DSM F-codes.',
  TRANSCRIPT_FIDELITY_INSTRUCTIONS
].join('\n');

/**
 * Appended to SOIP tool system prompts so aid-specific tone/directions stay, while
 * section headers stay machine-compatible with the shared copy UX.
 */
export const SOIP_STRUCTURE_CONTRACT = [
  'MACHINE OUTPUT CONTRACT (overrides conflicting section outlines in the style guide above):',
  'Use these four SOIP headers for independently copyable clinical narrative:',
  'Subjective:',
  'Objective:',
  'Interventions:',
  'Plan:',
  'After Plan, Medical Necessity may document the supported clinical reason for this service as a separate section. Use only evidence supplied by the clinician.',
  'Interventions must be a comma-separated list (not paragraphs).'
].join('\n');

/**
 * Machine-enforced treatment-plan section contract.
 * Independently copyable Goal N / Objective N panels depend on these exact titles.
 * Scale rules match paste-import review (1–10 current → target, measurement method).
 */
export const TREATMENT_PLAN_OUTPUT_INSTRUCTIONS = [
  TREATMENT_PLAN_FOCUS_AND_INTERVENTIONS,
  'Return the treatment plan only—no preamble, title block, or closing commentary.',
  'Use these headers exactly, each on its own line, then the body on the following lines:',
  'Presenting Problem:',
  'Diagnosis:',
  'Diagnostic Justification:',
  'Prescribed Frequency:',
  'Goal 1:',
  'Objective 1.1:',
  'Interventions 1.1:',
  'Projected Time to Completion 1:',
  'Goal 2:',
  'Objective 2.1:',
  'Interventions 2.1:',
  'Projected Time to Completion 2:',
  'Goal 3:',
  'Objective 3.1:',
  'Interventions 3.1:',
  'Discharge Plan:',
  'Number objectives as Goal#.Objective# (Objective 1.1 under Goal 1, Objective 2.1 under Goal 2).',
  'Objectives must be SMART and ratable on a 1–10 scale.',
  'Every Objective MUST include: current baseline level, target level, what level 1 and level 10 look like for that objective, and how progress is measured (self-report, family report, school report, and/or clinical observation as applicable).',
  'Preferred scale phrasing: "from a current baseline level 7 to a level 3 or below on a 1–10 scale. On this rating scale, a level 10 represents …, whereas a level 1 represents …".',
  'Projected Time to Completion should be a duration in months (e.g. "3 months") when possible.',
  TREATMENT_PLAN_TIMEFRAME_INSTRUCTIONS,
  'Use the clinician transcript in full: include specific details, quotes, and functional examples rather than generic summaries.',
  'For both new and updated plans, preserve the supplied presenting problem, diagnosis, diagnostic justification and prescribed frequency. If the source does not support a field, state that clinician clarification is needed; never invent diagnoses, consent or baseline ratings.'
].join('\n');

/**
 * Appended to every treatment-plan system prompt so H0004 / Skill Builders / TPT / etc.
 * keep unique writing directions but share form and scale rules with paste import.
 */
export const TREATMENT_PLAN_STRUCTURE_CONTRACT = [
  TREATMENT_PLAN_FOCUS_AND_INTERVENTIONS,
  TREATMENT_PLAN_TIMEFRAME_INSTRUCTIONS,
  'MACHINE OUTPUT CONTRACT (overrides conflicting outline headings in the style guide above):',
  'Emit ONLY these headers (each on its own line): Presenting Problem:, Diagnosis:, Diagnostic Justification:, Prescribed Frequency:, Goal 1:, Objective 1.1:, Interventions 1.1:, Projected Time to Completion 1:, Goal 2:, Objective 2.1:, Interventions 2.1:, Projected Time to Completion 2:, Goal 3:, Objective 3.1:, Interventions 3.1:, Projected Time to Completion 3:, Discharge Plan:.',
  'For new and updated plans, populate context from supplied evidence only. Mark unsupported diagnosis, justification, frequency or baseline ratings for clinician clarification instead of inventing them.',
  'Number objectives as Goal#.Objective# (Objective 1.1 under Goal 1, Objective 2.1 under Goal 2). Add Objective 1.2 only when a second objective is clinically needed under the same goal.',
  'Every Objective MUST include a 1–10 scale with current and target using phrasing like "from a current baseline level 7 to a level 3 or below" (or "to a level 8 or higher"), plus explicit definitions of what level 1 and level 10 look like for THAT objective, and measurement via self-report / family / school / clinical observation as applicable.',
  'Also emit Discharge Plan: with concrete step-down/discharge criteria and prescribed frequency when known.',
  'Do NOT use alternate top-level outlines such as Presenting Concerns or Services and Support Plan.',
  'Keep this aid’s tone and wording appropriate for the service line, but use the Goal / Objective / Projected Time / Discharge structure above so charts, copy panels, and paste-import stay consistent.'
].join('\n');

/**
 * Extra contract for H0004 plan only — same Goal/Objective machine format as psychotherapy,
 * but bachelor’s / skills-based directions (never psychotherapy clinical framing).
 */
export const H0004_PLAN_TONE_CONTRACT = [
  'H0004 / BACHELOR’S TONE CONTRACT (same headers as psychotherapy plans; different clinical voice):',
  'Follow this aid’s H0004 parameters and directions for skills-based supportive services.',
  'Use clear, non-clinical, strengths-based language appropriate for bachelor’s-level facilitators.',
  'Do NOT write psychotherapy-sounding goals or objectives (no psychodynamic, CBT protocol, insight-oriented, or licensed-psychotherapy clinical framing unless the facilitator already provided that exact wording).',
  'Prefer coping skills, communication, behavioral support, environmental stressors, and daily-functioning language from the H0004 system directions.',
  'Retain the shared Presenting Problem / Diagnosis / Diagnostic Justification / Prescribed Frequency headers within provider scope, followed by Goal / Objective / Interventions N.M / Projected Time / Discharge headers — never Presenting Concerns or alternate outlines as section headers.'
].join('\n');

export const TREATMENT_PLAN_TOOL_IDS = new Set([
  'clinical_psychotherapy_plan',
  'clinical_skill_builders_plan',
  'clinical_tpt_plan',
  'clinical_h0004_plan',
  'clinical_individual_plan',
  'clinical_90791_intake_plan'
]);

/** Tools that use the shared SOIP Subjective/Objective/Interventions/Plan panels. */
export const SOIP_PROGRESS_NOTE_TOOL_IDS = new Set([
  'clinical_psychotherapy_note',
  'clinical_family_note',
  'clinical_h2014_group',
  'clinical_h2014_individual',
  'clinical_h0004_note',
  'clinical_h2011_note',
  'clinical_tpt_note'
]);

/** Single-paragraph / freeform Colorado documentation (not SOIP). */
export const COLORADO_FREEFORM_TOOL_IDS = new Set([
  'clinical_h0023_full_packet',
  'clinical_h0031_additional',
  'clinical_h0032_plan_development'
]);

export const PROGRESS_NOTE_TOOL_IDS = new Set([
  ...SOIP_PROGRESS_NOTE_TOOL_IDS,
  ...COLORADO_FREEFORM_TOOL_IDS,
  'clinical_cs_note_build'
]);

export function isCsNoteBuildToolId(toolId) {
  return String(toolId || '') === 'clinical_cs_note_build';
}

export function isTreatmentPlanToolId(toolId) {
  return TREATMENT_PLAN_TOOL_IDS.has(String(toolId || ''));
}

export function isSoipProgressNoteToolId(toolId) {
  return SOIP_PROGRESS_NOTE_TOOL_IDS.has(String(toolId || ''));
}

export function isColoradoFreeformToolId(toolId) {
  return COLORADO_FREEFORM_TOOL_IDS.has(String(toolId || ''));
}

/** 90785 Interactive Complexity — progress notes (and Code Decider) only. */
export function isProgressNoteToolId(toolId) {
  const id = String(toolId || '');
  return PROGRESS_NOTE_TOOL_IDS.has(id) || id === 'clinical_code_decider';
}

export function shouldUseGeminiPro(toolId) {
  const id = String(toolId || '');
  return TREATMENT_PLAN_TOOL_IDS.has(id) || PROGRESS_NOTE_TOOL_IDS.has(id) || id === 'clinical_h0031_intake';
}

export function getOutputInstructionsForTool(toolId) {
  const id = String(toolId || '');
  if (isSoipProgressNoteToolId(id)) return PROGRESS_NOTE_OUTPUT_INSTRUCTIONS;
  if (isColoradoFreeformToolId(id)) return COLORADO_FREEFORM_PARAGRAPH_INSTRUCTIONS;
  if (id === 'clinical_h0031_intake') return H0031_INTAKE_OUTPUT_INSTRUCTIONS;
  if (id === 'clinical_90791_intake_plan') return INTAKE_PLAN_OUTPUT_INSTRUCTIONS;
  if (id === 'clinical_90791_note_aid') return [INTAKE_OUTPUT_INSTRUCTIONS, necessity90791].join('\n');
  if (isTreatmentPlanToolId(id)) return TREATMENT_PLAN_OUTPUT_INSTRUCTIONS;
  return null;
}

/**
 * Normalize tool definitions so SOIP notes and treatment plans share one contract.
 * Call once when exporting CLINICAL_NOTE_AGENT_TOOLS.
 */
export function applySharedNoteAidToolContracts(tools) {
  return (Array.isArray(tools) ? tools : []).map((tool) => {
    if (!tool || typeof tool !== 'object') return tool;
    const id = String(tool.id || '');
    const next = { ...tool };

    if (isSoipProgressNoteToolId(id)) {
      next.outputInstructions = PROGRESS_NOTE_OUTPUT_INSTRUCTIONS;
      next.maxOutputTokens = Math.max(Number(tool.maxOutputTokens || 0), 4000);
      next.model = tool.model || DEFAULT_CLINICAL_NOTE_MODEL;
      next.sectionSchema = 'soip';
      const prompt = String(tool.systemPrompt || '');
      if (!prompt.includes('MACHINE OUTPUT CONTRACT') && id !== 'clinical_psychotherapy_note') {
        next.systemPrompt = `${prompt.trim()}\n\n${SOIP_STRUCTURE_CONTRACT}`;
      }
    }

    if (isColoradoFreeformToolId(id)) {
      next.outputInstructions = COLORADO_FREEFORM_PARAGRAPH_INSTRUCTIONS;
      next.maxOutputTokens = Math.max(Number(tool.maxOutputTokens || 0), 2000);
      next.sectionSchema = 'colorado_freeform';
      const prompt = String(tool.systemPrompt || '');
      if (!prompt.includes('COLORADO FREEFORM CONTRACT')) {
        next.systemPrompt = `${prompt.trim()}\n\nCOLORADO FREEFORM CONTRACT:\n${COLORADO_FREEFORM_PARAGRAPH_INSTRUCTIONS}`;
      }
    }

    if (id === 'clinical_h0031_intake') {
      next.outputInstructions = H0031_INTAKE_OUTPUT_INSTRUCTIONS;
      next.maxOutputTokens = Math.max(Number(tool.maxOutputTokens || 0), 8000);
      next.model = tool.model || DEFAULT_CLINICAL_NOTE_MODEL;
      next.sectionSchema = 'h0031_intake';
      const prompt = String(tool.systemPrompt || '');
      if (!prompt.includes('H0031 INTAKE CONTRACT')) {
        next.systemPrompt = `${prompt.trim()}\n\nH0031 INTAKE CONTRACT:\n${H0031_INTAKE_OUTPUT_INSTRUCTIONS}`;
      }
    }

    if (id === 'clinical_90791_intake_plan' || id === 'clinical_90791_note_aid') {
      next.outputInstructions = getOutputInstructionsForTool(id);
      next.maxOutputTokens = Math.max(Number(tool.maxOutputTokens || 0), 12000);
      next.sectionSchema = 'intake';
      next.systemPrompt = `${String(tool.systemPrompt || '').trim()}\n\n${next.outputInstructions}`;
    }

    if (isTreatmentPlanToolId(id) && id !== 'clinical_90791_intake_plan') {
      next.outputInstructions = getOutputInstructionsForTool(id) || TREATMENT_PLAN_OUTPUT_INSTRUCTIONS;
      next.maxOutputTokens = Math.max(Number(tool.maxOutputTokens || 0), 4000);
      next.model = tool.model || DEFAULT_CLINICAL_NOTE_MODEL;
      next.sectionSchema = 'treatment_plan';
      const prompt = String(tool.systemPrompt || '');
      if (!prompt.includes('MACHINE OUTPUT CONTRACT')) {
        next.systemPrompt = `${prompt.trim()}\n\n${TREATMENT_PLAN_STRUCTURE_CONTRACT}`;
      }
      if (id === 'clinical_h0004_plan' && !String(next.systemPrompt || '').includes('H0004 / BACHELOR')) {
        next.systemPrompt = `${String(next.systemPrompt || '').trim()}\n\n${H0004_PLAN_TONE_CONTRACT}`;
      }
    }

    if (/^clinical_h\d{4}(?:_|$)/i.test(id)) {
      const instruction = 'H-code note requirement: omit Mental Status Examination entirely. Do not generate, infer, or prefill MSE findings. Keep separately provided safety/risk information in its appropriate section.';
      next.outputInstructions = `${next.outputInstructions || ''}\n${instruction}`;
      next.systemPrompt = `${next.systemPrompt || ''}\n${instruction}`;
    }
    return next;
  });
}
