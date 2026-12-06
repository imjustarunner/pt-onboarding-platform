import { clinicalClientPresent, mentalStatusOmissionReason } from './clinicalEncounterRequirements.js';
/**
 * Helpers for Note Workspace workspace: SOAP mapping, treatment plans, interventions, copy text.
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

export const SOAP_SECTION_DEFS = [
  { key: 'Subjective', letter: 'S', label: 'Subjective', aliases: ['Symptom Description and Subjective Report', 'S - Subjective'] },
  { key: 'Objective', letter: 'O', label: 'Objective', aliases: ['Objective Content', 'O - Objective'] },
  { key: 'Interventions', letter: 'I', label: 'Interventions', aliases: ['Interventions Used', 'I - Interventions'] },
  { key: 'Plan', letter: 'P', label: 'Plan', aliases: ['P - Plan'] }
];

const SOAP_HEADER_NAMES =
  'Symptom Description and Subjective Report|Subjective|S\\s*-\\s*Subjective|Objective Content|Objective|O\\s*-\\s*Objective|Interventions Used|Interventions|I\\s*-\\s*Interventions|Plan|P\\s*-\\s*Plan';

/**
 * Match SOAP headers including common model formats:
 *   **1. Symptom Description and Subjective Report**
 *   1. Subjective:
 *   **Objective Content**
 */
const SOAP_INLINE_HEADER_RE = new RegExp(
  `^(?:\\*\\*)?(?:\\d+[\\.\\)\\s-]*)?(?:\\*\\*)?(${SOAP_HEADER_NAMES})(?:\\*\\*)?\\s*(?::\\s*(.*)|$)`,
  'i'
);

/** Goal N / Objective N / Discharge / Projected Time — EHR paste + structured plan UI. */
const TREATMENT_PLAN_HEADER_RE =
  /^(?:\d+[\).\s-]*)?(?:\*\*)?(Treatment\s+Goal\s*(\d+)|Goal\s*(\d+)|Objective\s*(\d+(?:\.\d+)?)?|Interventions?\s*\d+\.\d+|Projected\s*Time\s*(?:to\s*Completion)?(?:\s*\d+)?|Estimated\s*Completion|Discharge\s*Criteria(?:\s*\/\s*Planning)?|Discharge\s*Plan|Discharge|Prescribed\s*Frequency(?:\s+of\s+Treatment)?|Presenting\s*Problem|Diagnostic\s*Justification|Diagnos(?:is|es))(?:\*\*)?\s*(?::\s*(.*)|$)/i;

function normalizeSectionKey(title) {
  let t = String(title || '').trim().toLowerCase();
  t = t.replace(/^\*+\s*/, '').replace(/\s*\*+$/, '');
  t = t.replace(/^\d+[\).\s-]+/, '').trim();
  for (const def of SOAP_SECTION_DEFS) {
    if (t === def.key.toLowerCase()) return def.key;
    if (def.aliases.some((a) => t === String(a).toLowerCase())) return def.key;
    if (t.startsWith(`${def.letter.toLowerCase()} -`) || t.startsWith(`${def.letter.toLowerCase()} `)) return def.key;
  }
  return null;
}

/**
 * Split treatment-plan prose into Goal N / Objective N / Projected Time / Discharge panels.
 * Returns ordered panel defs: { id, title, text, isTreatmentPlan, kind, index }.
 */
export function parseTreatmentPlanPanelsFromText(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];

  const lines = raw.split(/\r?\n/);
  const panels = [];
  let current = null;
  let lastGoalIndex = null;

  const flush = () => {
    if (!current) return;
    const body = current.buffer.join('\n').trim();
    if (body || current.kind === 'goal' || current.kind === 'objective') {
      panels.push({
        id: current.id,
        title: current.title,
        text: body,
        isTreatmentPlan: true,
        kind: current.kind,
        index: current.index
      });
    }
    current = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (current) current.buffer.push(line);
      continue;
    }
    const match = trimmed.replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').match(TREATMENT_PLAN_HEADER_RE);
    if (match) {
      flush();
      const label = String(match[1] || '').trim();
      const treatmentGoalNum = match[2] ? Number(match[2]) : null;
      const plainGoalNum = match[3] != null && match[3] !== '' ? Number(match[3]) : null;
      const goalNum = plainGoalNum != null && !Number.isNaN(plainGoalNum)
        ? plainGoalNum
        : (treatmentGoalNum != null && !Number.isNaN(treatmentGoalNum) ? treatmentGoalNum : null);
      const objRef = match[4] != null && String(match[4]).trim() !== '' ? String(match[4]).trim() : null;
      const bodyInline = String(match[5] || '').trim();
      let kind = 'other';
      let index = null;
      let id = label;
      let title = label;
      const lower = label.toLowerCase();
      if (/^diagnos|^presenting|^diagnostic\s+justification|^prescribed\s+frequency/.test(lower)) {
        kind = 'intro';
        id = label.replace(/\s+/g, '_');
        title = label.replace(/:$/, '');
      } else if (goalNum != null && !Number.isNaN(goalNum) && /goal/.test(lower)) {
        kind = 'goal';
        index = goalNum;
        lastGoalIndex = goalNum;
        id = `Goal ${goalNum}`;
        title = `Goal ${goalNum}`;
      } else if (/^objective/i.test(lower)) {
        kind = 'objective';
        const ref = objRef || String(lastGoalIndex || 1);
        index = Number(String(ref).split('.')[0]) || lastGoalIndex || 1;
        id = objRef ? `Objective ${objRef}` : `Objective ${index}`;
        title = id;
      } else if (/^interventions?/i.test(lower)) {
        kind = 'interventions';
        const ref = label.match(/\d+\.\d+/)[0];
        index = Number(ref.split('.')[0]);
        id = `Interventions ${ref}`;
        title = id;
      } else if (/^projected\s*time|^estimated\s+completion/i.test(lower)) {
        kind = 'projected_time';
        index = lastGoalIndex;
        id = lastGoalIndex != null ? `Projected Time ${lastGoalIndex}` : 'Projected Time';
        title = id;
      } else if (/^discharge/i.test(lower)) {
        kind = 'discharge';
        id = 'Discharge Plan';
        title = 'Discharge Plan';
      }
      current = { id, title, kind, index, buffer: bodyInline ? [bodyInline] : [] };
      continue;
    }
    // Diagnosis / ICD lines must not pad Goal body when they appear without a header.
    if (
      current?.kind === 'goal'
      && (/^diagnos(?:is|es|tic)\b/i.test(trimmed) || /^[A-Z][0-9][0-9A-Z](?:\.[0-9A-Z]{1,4})?\b/.test(trimmed))
    ) {
      flush();
      current = {
        id: 'Diagnosis',
        title: 'Diagnosis',
        kind: 'intro',
        index: null,
        buffer: [trimmed]
      };
      continue;
    }
    if (!current) {
      // preamble before first Goal — keep as Intro if substantial
      current = { id: 'Treatment Plan Intro', title: 'Treatment Plan Intro', kind: 'intro', index: null, buffer: [line] };
    } else {
      current.buffer.push(line);
    }
  }
  flush();

  // Prefer real plan structure: at least one Goal + one Objective
  const hasGoal = panels.some((p) => p.kind === 'goal');
  const hasObj = panels.some((p) => p.kind === 'objective');
  if (!hasGoal || !hasObj) return [];
  return panels;
}

/** Build alternating Goal/Objective panels from a sections map or Output blob. */
export function buildTreatmentPlanPanels(sectionsObj) {
  const sections = sectionsObj && typeof sectionsObj === 'object' ? { ...sectionsObj } : {};
  const fromKeys = [];
  const keyRe = /^(Goal|Objective|Interventions?|Projected\s*Time(?:\s*to\s*Completion)?|Discharge(?:\s*Plan)?)\s*(\d+(?:\.\d+)?)?$/i;
  for (const [k, v] of Object.entries(sections)) {
    const m = String(k || '').trim().match(keyRe);
    if (!m) continue;
    const text = String(v || '').trim();
    if (!text) continue;
    const label = m[1];
    const ref = m[2] || null;
    const num = ref ? Number(ref.split('.')[0]) : null;
    let kind = 'other';
    let id = String(k).trim();
    let title = id;
    if (/^goal$/i.test(label) && num != null) {
      kind = 'goal';
      id = `Goal ${num}`;
      title = id;
    } else if (/^objective$/i.test(label) && num != null) {
      kind = 'objective';
      id = `Objective ${ref}`;
      title = id;
    } else if (/^interventions?$/i.test(label) && ref?.includes('.')) {
      kind = 'interventions';
      id = `Interventions ${ref}`;
      title = id;
    } else if (/^projected/i.test(label)) {
      kind = 'projected_time';
      id = num != null ? `Projected Time ${num}` : 'Projected Time';
      title = id;
    } else if (/^discharge/i.test(label)) {
      kind = 'discharge';
      id = 'Discharge Plan';
      title = id;
    }
    fromKeys.push({ sourceKey: k, id, title, text, isTreatmentPlan: true, kind, index: num });
  }
  if (fromKeys.filter((p) => p.kind === 'goal').length && fromKeys.filter((p) => p.kind === 'objective').length) {
    // Sort Goal1, Obj1, Time1, Goal2, ...
    fromKeys.sort((a, b) => {
      const ai = a.index ?? (a.kind === 'discharge' ? 999 : 0);
      const bi = b.index ?? (b.kind === 'discharge' ? 999 : 0);
      if (ai !== bi) return ai - bi;
      const objectiveKinds = ['objective', 'interventions'];
      if (objectiveKinds.includes(a.kind) && objectiveKinds.includes(b.kind)) {
        const objectiveNumber = (panel) => Number(panel.id.match(/\.(\d+)$/)?.[1] || 0);
        return objectiveNumber(a) - objectiveNumber(b) || (a.kind === b.kind ? 0 : a.kind === 'objective' ? -1 : 1);
      }
      const order = { goal: 0, objective: 1, interventions: 1, projected_time: 2, discharge: 3, intro: -1, other: 4 };
      return (order[a.kind] ?? 9) - (order[b.kind] ?? 9);
    });
    return fromKeys;
  }

  const blob =
    String(sections.Output || '').trim()
    || String(sections['Treatment Plan'] || '').trim()
    || (Object.keys(sections).length === 1 ? String(Object.values(sections)[0] || '').trim() : '');
  if (blob) return parseTreatmentPlanPanelsFromText(blob);
  return [];
}

/**
 * Split raw note text (including a single "Output" blob) into SOAP section keys.
 * Handles inline headers like "1. Subjective: Client reported…"
 */
export function parseSoapSectionsFromText(text) {
  const raw = String(text || '').trim();
  if (!raw) return {};

  const lines = raw.split(/\r?\n/);
  const sections = {};
  let currentKey = null;
  let buffer = [];

  const flush = () => {
    if (!currentKey) return;
    const content = buffer.join('\n').trim();
    if (content) sections[currentKey] = content;
    buffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (currentKey) buffer.push(line);
      continue;
    }
    const match = trimmed.replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').match(SOAP_INLINE_HEADER_RE);
    if (match) {
      const key = normalizeSectionKey(match[1]);
      if (key) {
        flush();
        currentKey = key;
        const inlineBody = String(match[2] || '').trim();
        if (inlineBody) buffer.push(inlineBody);
        continue;
      }
    }
    buffer.push(line);
  }
  flush();
  return sections;
}

/** Expand a sections map when the model returned one numbered Output blob. */
export function expandSoapSections(sectionsObj) {
  const sections = sectionsObj && typeof sectionsObj === 'object' ? { ...sectionsObj } : {};
  const soapCount = SOAP_SECTION_DEFS.filter((d) => String(sections[d.key] || '').trim()).length;
  if (soapCount >= 2) return sections;

  const blob =
    String(sections.Output || '').trim() ||
    (Object.keys(sections).length === 1 ? String(Object.values(sections)[0] || '').trim() : '');
  if (!blob) return sections;

  // Mixed intake/plan blobs must remain whole rather than losing non-SOIP content.
  const headings = blob.split(/\r?\n/).map((line) => line.trim().replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').replace(/^\d+[.)]\s*/, '').split(':')[0].trim());
  if (INTAKE_SECTION_TITLES.filter((title) => !['Objective Content', 'Plan'].includes(title)).some((title) => headings.includes(title)) || /(?:^|\n)\s*(?:\*\*)?Goal\s+\d/i.test(blob)) return sections;
  const parsed = parseSoapSectionsFromText(blob);
  if (Object.keys(parsed).length < 2) return sections;

  const { Output: _drop, ...rest } = sections;
  return { ...rest, ...parsed };
}

export function extractSections(obj) {
  if (!obj || typeof obj !== 'object') return {};
  let out = {};
  if (obj.sections && typeof obj.sections === 'object' && !Array.isArray(obj.sections)) {
    out = { ...obj.sections };
  } else {
    for (const [k, v] of Object.entries(obj)) {
      const key = String(k || '').trim();
      if (!key) continue;
      if (key.toLowerCase() === 'meta' || key.toLowerCase() === 'metadata') continue;
      if (typeof v === 'string') out[key] = v;
    }
  }
  return expandSoapSections(out);
}

export function parseDraftOutputObject(draft) {
  const raw = draft?.output_json ?? draft?.outputJson ?? draft?.raw?.output_json ?? draft?.raw?.outputJson;
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

export function soapSectionTextFromDraft(draft, key) {
  const sections = extractSections(parseDraftOutputObject(draft) || {});
  return String(sections[key] || '').trim();
}

/**
 * Returns ordered display panels.
 * Prefer treatment-plan Goal/Objective structure when present (even if the word
 * "Objective" would also match SOAP) — otherwise TP writers get mis-labeled as
 * "O - Objective" progress notes. Fall back to SOAP when ≥2 SOAP sections.
 */
export function buildDisplaySections(sectionsObj, { preferTreatmentPlan = false, preferIntake = false } = {}) {
  const sections = expandSoapSections(
    sectionsObj && typeof sectionsObj === 'object' ? sectionsObj : {}
  );

  const intake = preferIntake || Object.keys(sections).some((key) => INTAKE_SECTION_TITLES.includes(key) && !['Objective Content', 'Plan', 'Diagnosis', 'Diagnostic Justification', 'Presenting Problem'].includes(key));
  const plainPanel = ([key, text]) => ({ id: key, title: key, text: String(text || '').trim(), letter: '', isSoap: false, isTreatmentPlan: false });
  const planPanels = buildTreatmentPlanPanels(sections);
  const planHasStructure = planPanels.some((p) => p.kind === 'goal')
    && planPanels.some((p) => p.kind === 'objective');
  if ((preferTreatmentPlan || planHasStructure) && planPanels.length >= 2) {
    const used = new Set(planPanels.map((p) => p.sourceKey || p.id));
    const extras = Object.entries(sections).filter(([key]) => !used.has(key) && !['Output', 'Treatment Plan'].includes(key)).map(plainPanel).filter((p) => p.text);
    return [...extras, ...planPanels.map((p) => ({
      ...p,
      letter: p.kind === 'goal' ? 'G' : p.kind === 'objective' ? 'O' : '',
      isSoap: false
    }))];
  }
  if (intake) return Object.entries(sections).map(plainPanel).filter((p) => p.text);

  const usedKeys = new Set();
  const soapPanels = [];

  for (const def of SOAP_SECTION_DEFS) {
    let text = '';
    for (const [k, v] of Object.entries(sections)) {
      const mapped = normalizeSectionKey(k);
      if (mapped === def.key) {
        text = String(v || '').trim();
        usedKeys.add(k);
        break;
      }
    }
    if (text) {
      soapPanels.push({
        id: def.key,
        letter: def.letter,
        title: `${def.letter} - ${def.label}`,
        text,
        isSoap: true,
        isTreatmentPlan: false
      });
    }
  }

  if (soapPanels.length >= 2) {
    const otherPanels = [];
    for (const [k, v] of Object.entries(sections)) {
      if (usedKeys.has(k)) continue;
      const text = String(v || '').trim();
      if (!text) continue;
      otherPanels.push({
        id: k,
        letter: '',
        title: k,
        text,
        isSoap: false,
        isTreatmentPlan: false
      });
    }
    return [...soapPanels, ...otherPanels];
  }

  if (planPanels.length >= 2) {
    return planPanels.map((p) => ({
      ...p,
      letter: p.kind === 'goal' ? 'G' : p.kind === 'objective' ? 'O' : '',
      isSoap: false
    }));
  }

  // Not enough SOAP / plan structure — show all sections in original order
  return Object.entries(sections)
    .map(([k, v]) => ({
      id: k,
      letter: normalizeSectionKey(k)
        ? SOAP_SECTION_DEFS.find((d) => d.key === normalizeSectionKey(k))?.letter || ''
        : '',
      title: normalizeSectionKey(k)
        ? `${SOAP_SECTION_DEFS.find((d) => d.key === normalizeSectionKey(k)).letter} - ${SOAP_SECTION_DEFS.find((d) => d.key === normalizeSectionKey(k)).label}`
        : k,
      text: String(v || '').trim(),
      isSoap: !!normalizeSectionKey(k),
      isTreatmentPlan: false
    }))
    .filter((p) => p.text);
}

export function formatFullNoteCopy({
  sections = {},
  meta = {},
  initials = '',
  dateOfService = '',
  dateWritten = '',
  noteTypeLabel = 'Progress Note',
  includeInteractiveComplexity = false
}) {
  const panels = buildDisplaySections(sections);
  const lines = [];
  lines.push('AI Generated Clinical Note');
  lines.push(`Client: ${initials || meta.initials || '—'}`);
  lines.push(`Date of Service: ${dateOfService || meta.dateOfService || '—'}`);
  const created = dateWritten || meta.dateWritten || meta.createdAt || '';
  if (created) lines.push(`Created: ${created}`);
  lines.push(`Note Type: ${noteTypeLabel}`);
  if (includeInteractiveComplexity || meta.includeInteractiveComplexity) {
    lines.push('Interactive Complexity: Included');
  }
  lines.push('');
  for (const panel of panels) {
    lines.push(panel.title);
    lines.push(panel.text);
    lines.push('');
  }
  return lines.join('\n').trim();
}

function mseStatusLabel(status, option = '') {
  const opt = String(option || '').trim();
  if (opt) return opt;
  const s = String(status || '').toLowerCase();
  if (s === 'not_assessed') return 'Not assessed';
  if (s === 'abnormal') return 'Abnormal';
  if (s === 'normal') return 'Normal';
  if (s === 'selected' || !s) return opt || '—';
  // Rich option stored directly in status
  if (s && s !== 'selected') return String(status);
  return '—';
}

/** Read-only MSE lines for chart copy / display. */
export function formatMentalStatusExamLines(mse, { domains = [] } = {}) {
  if (!mse) return [];
  if (mse.allNotAssessed) return ['All domains not assessed'];
  if (mse.allNormal) return ['All domains within normal limits'];
  const list = domains.length ? domains : Object.keys(mse.domains || {});
  const lines = [];
  for (const domain of list) {
    const val = mse.domains?.[domain] || { status: '', option: '', detail: '' };
    const label = mseStatusLabel(val.status, val.option);
    const detail = String(val.detail || '').trim();
    if (!label || label === '—') {
      lines.push(`${domain}: (not selected)`);
      continue;
    }
    const isLegacyAbnormal = String(val.status || '').toLowerCase() === 'abnormal';
    lines.push(detail && (isLegacyAbnormal || val.option) ? `${domain}: ${label} — ${detail}` : `${domain}: ${label}`);
  }
  return lines;
}

export function formatRiskAssessmentText(risk) {
  if (!risk) return '';
  const bits = [];
  if (risk.patientDeniesAll) {
    bits.push('Patient denies all areas of risk and no contraindications.');
  } else {
    const items = risk.items && typeof risk.items === 'object' ? risk.items : null;
    if (items && Object.keys(items).length) {
      for (const [name, cell] of Object.entries(items)) {
        const label = mseStatusLabel(cell?.status, cell?.option);
        const detail = String(cell?.detail || '').trim();
        if (!label || label === '—') continue;
        bits.push(detail ? `${name}: ${label} — ${detail}` : `${name}: ${label}`);
      }
    } else {
      const areas = Array.isArray(risk.areas) ? risk.areas : [];
      for (const a of areas.filter((row) => String(row?.name || '').trim())) {
        const level = a.level ? ` (${String(a.level).replace(/_/g, ' ')})` : '';
        const details = String(a.details || '').trim();
        bits.push(details ? `${a.name}${level}: ${details}` : `${a.name}${level}`);
      }
    }
  }
  const factors = Array.isArray(risk.protectiveFactors)
    ? risk.protectiveFactors.map((f) => String(f || '').trim()).filter(Boolean)
    : [];
  if (factors.length) bits.push(`Protective factors: ${factors.join('; ')}`);
  const notes = String(risk.notes || '').trim();
  if (notes) bits.push(`Notes: ${notes}`);
  if (risk.patientDeniesAll && bits.length === 1) return bits[0];
  return bits.length ? bits.join('\n') : 'Risk areas documented.';
}

/**
 * Build medications block from clinical-responses sections (intake medications fields).
 * @returns {{ noneCurrently: boolean, items: Array<{name:string,dose:string}>, commentsHtml: string } | null}
 */
export function medicationsFromClinicalSections(sections = []) {
  let medsText = '';
  let takingRaw = '';
  for (const section of sections || []) {
    for (const field of section?.fields || []) {
      const key = String(field?.key || '').toLowerCase();
      const label = String(field?.label || '').toLowerCase();
      const value = String(field?.value || '').trim();
      if (!value) continue;
      if (
        /currently_taking_medications/.test(key)
        || /currently taking medications/.test(label)
        || /are you currently taking medications/.test(label)
      ) {
        takingRaw = value;
      }
      if (
        /medications_list/.test(key)
        || (/medication/.test(key) && !/currently_taking/.test(key) && !/means_medications/.test(key))
        || /current medications/.test(label)
        || /medications list/.test(label)
        || (/^medications$/.test(label))
      ) {
        medsText = value;
      }
    }
  }
  const taking = takingRaw.toLowerCase();
  if (taking === 'no' || taking === 'n' || taking === 'none') {
    return { noneCurrently: true, items: [], commentsHtml: '' };
  }
  if (!medsText) {
    if (taking === 'yes' || taking === 'y') {
      return { noneCurrently: false, items: [{ name: '', dose: '' }], commentsHtml: '' };
    }
    return null;
  }
  if (/^(none|n\/a|na|no meds?|not currently)\b/i.test(medsText)) {
    return { noneCurrently: true, items: [], commentsHtml: medsText };
  }
  const chunks = medsText
    .split(/\n|;|\u2022|\|/g)
    .map((s) => s.replace(/^[\s\-*]+/, '').trim())
    .filter(Boolean);
  const items = chunks.map((chunk) => {
    const m = chunk.match(/^(.+?)\s*[—\-–,:]\s+(.+)$/);
    if (m) return { name: m[1].trim(), dose: m[2].trim() };
    const doseMatch = chunk.match(/^(.+?)\s+(\d[\w./%\-\s]*)$/);
    if (doseMatch && doseMatch[1].split(/\s+/).length <= 4) {
      return { name: doseMatch[1].trim(), dose: doseMatch[2].trim() };
    }
    return { name: chunk, dose: '' };
  }).filter((row) => row.name);
  if (!items.length) return { noneCurrently: false, items: [], commentsHtml: medsText };
  return { noneCurrently: false, items, commentsHtml: '' };
}


export function formatMedicationsText(medications) {
  if (!medications) return '';
  if (medications.noneOnFile) return ['No medications on file.', medications.commentsHtml].filter(Boolean).join('\n');
  if (medications.noneCurrently) {
    const comments = String(medications.commentsHtml || medications.comments || '').trim();
    return comments ? `None currently.\n${comments}` : 'None currently.';
  }
  const items = (medications.items || [])
    .filter((m) => String(m?.name || '').trim())
    .map((m) => {
      const details = [m.dose, m.frequency, m.route, m.prescriber && `Prescriber: ${m.prescriber}`].map(value => String(value || '').trim()).filter(Boolean);
      return details.length ? `${m.name} — ${details.join(' · ')}` : m.name;
    });
  const comments = String(medications.commentsHtml || medications.comments || '').trim();
  return [...items, comments].filter(Boolean).join('\n');
}

export function formatObjectiveRatingLine(r) {
  const goal = r.goalIndex != null ? `G${r.goalIndex}` : '';
  const obj = r.objectiveIndex != null ? `O${r.objectiveIndex}` : '';
  const prefix = [goal, obj].filter(Boolean).join(' · ');
  const text = r.objectiveText || r.goalText || 'Objective';
  const disp = String(r.disposition || 'rated').replace(/_/g, ' ');
  if (r.disposition === 'measured') return `${prefix ? `${prefix} ` : ''}${text}: Observation using objective measure: ${r.notes || ''}`;
  if (r.disposition && r.disposition !== 'rated') {
    return `${prefix ? `${prefix} ` : ''}${text}: ${disp}`;
  }
  const val = r.scaleValue != null ? `${r.scaleValue}/10` : '—';
  const target = r.scaleTarget != null ? ` (goal ${r.scaleTarget})` : '';
  const progress = r.progressLabel ? ` · ${String(r.progressLabel).replace(/_/g, ' ')}` : '';
  const rater =
    r.raterKind && r.raterKind !== 'clinician'
      ? ` · ${r.raterLabel || r.raterKind}`
      : '';
  return `${prefix ? `${prefix} ` : ''}${text}: ${val}${target}${progress}${rater}`;
}

/** Full chart note text including clinical sections + SOAP (for EHR paste). */
export function formatChartClinicalNoteCopy({
  note = {},
  panels = [],
  mseDomains = []
} = {}) {
  const lines = [];
  const title = note.title || 'Clinical note';
  lines.push(title);
  if (note.dateOfService) lines.push(`Date of service: ${String(note.dateOfService).slice(0, 10)}`);
  if (note.serviceCode) lines.push(`Service code: ${note.serviceCode}`);
  if (note.noteType) lines.push(`Note type: ${String(note.noteType).replace(/_/g, ' ')}`);
  const sc = note.structuredChart || note.metadata?.structuredChart || {};
  if (sc.participants) lines.push(`Participants: ${sc.participants}`);
  if (sc.durationMinutes != null && sc.durationMinutes !== '') {
    lines.push(`Duration: ${sc.durationMinutes} min`);
  }
  lines.push('');

  const dx = note.primaryDiagnosis;
  if (dx?.icd10Code || dx?.description) {
    lines.push('Diagnosis');
    lines.push([dx.icd10Code, dx.description].filter(Boolean).join(' — '));
    lines.push('');
  }
  const justification = note.diagnosticJustification || sc.diagnosticJustification;
  if (justification) {
    lines.push('Diagnostic justification');
    lines.push(String(justification).trim());
    lines.push('');
  }

  const ratings = note.objectiveRatings || [];
  if (ratings.length) {
    lines.push('Treatment objective ratings');
    for (const r of ratings) lines.push(formatObjectiveRatingLine(r));
    lines.push('');
  }

  const omission = mentalStatusOmissionReason({serviceCode:note.serviceCode || note.metadata?.serviceCode,clientPresent:clinicalClientPresent({...note.metadata,structuredChart:sc}),reason:sc.skippedMseReason});
  if (omission) {
    lines.push('Mental status exam');
    lines.push(omission);
    lines.push('');
  } else if (sc.mentalStatusExam) {
    lines.push('Mental status exam');
    for (const line of formatMentalStatusExamLines(sc.mentalStatusExam, { domains: mseDomains })) {
      lines.push(line);
    }
    lines.push('');
  }

  const riskText = formatRiskAssessmentText(sc.riskAssessment);
  if (riskText) {
    lines.push('Risk assessment');
    lines.push(riskText);
    lines.push('');
  }

  const medText = formatMedicationsText(sc.medications);
  if (medText) {
    lines.push('Medications');
    lines.push(medText);
    lines.push('');
  }

  for (const panel of panels) {
    lines.push(panel.title);
    lines.push(panel.text);
    lines.push('');
  }

  const providerStmt = String(note.attestation?.statement || '').trim();
  const supervisorStmt = String(note.supervisorCosign?.statement || '').trim();
  if (providerStmt || supervisorStmt) {
    lines.push('Electronic signature');
    if (providerStmt) lines.push(providerStmt);
    if (note.attestation?.ipAddress) {
      lines.push(`Provider e-signature IP: ${note.attestation.ipAddress}`);
    }
    if (supervisorStmt) lines.push(supervisorStmt);
    if (note.supervisorCosign?.ipAddress) {
      lines.push(`Supervisor e-signature IP: ${note.supervisorCosign.ipAddress}`);
    }
    lines.push('');
  }

  const cosignHistory = note.supervisorCosignHistory || note.metadata?.supervisorCosignHistory || [];
  for (const signature of cosignHistory) {
    lines.push('Earlier signed version · supervisor cosign');
    if (signature.statement) lines.push(String(signature.statement));
    lines.push(`Signed: ${signature.cosignedAt || 'Not recorded'} · user #${signature.cosignedByUserId || 'Not recorded'}`);
    lines.push('Applies to the earlier version; later additions require their own review.');
    lines.push('');
  }

  for (const entry of note.addenda || []) {
    const kind = entry.entryKind || entry.entry_kind;
    lines.push(({addendum:'Addendum',correction:'Amendment / correction',late_entry:'Late entry'})[kind] || 'Historical entry');
    lines.push(String(entry.body || ''));
    if (entry.reason || entry.entry_reason) lines.push(`Reason: ${entry.reason || entry.entry_reason}`);
    lines.push(`Entered: ${entry.createdAt || entry.created_at || 'Not recorded'} · user #${entry.createdByUserId || entry.created_by_user_id || 'Not recorded'}`);
    if (entry.authorSignedAt || entry.author_signed_at) lines.push(`Author signed: ${entry.authorSignedAt || entry.author_signed_at}`);
    lines.push('');
  }
  if (note.needsSupervisorCosign) lines.push('Supervisor approval pending.');
  return lines.join('\n').trim();
}

export function formatDraftListDate(raw) {
  try {
    if (!raw) return { month: '', day: '' };
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return { month: '', day: '' };
    return {
      month: d.toLocaleString('en-US', { month: 'short' }).toUpperCase(),
      day: String(d.getDate()).padStart(2, '0')
    };
  } catch {
    return { month: '', day: '' };
  }
}

export function formatDraftListTime(raw) {
  try {
    if (!raw) return '';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-US', { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function todayIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
