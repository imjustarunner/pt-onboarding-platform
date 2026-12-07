import { extractDiagnosisEvidence } from './importedDiagnosisEvidence.service.js';
/**
 * Parse pasted intake note text into ordered independent sections for review.
 */

export const CANONICAL_INTAKE_SECTIONS = [
  'Biopsychosocial Assessment',
  'Presenting Problem',
  'Chief Complaint',
  'Identification',
  'History of Present Problem',
  'History of Present Illness',
  'Psychiatric History',
  'Trauma History',
  'Family Psychiatric History',
  'Medical Conditions & History',
  'Medical History',
  'Substance Use',
  'Substance Use History',
  'Current Medications',
  'Family History',
  'Social History',
  'Spiritual/Cultural Factors',
  'Developmental History',
  'Educational/Vocational History',
  'Legal History',
  'SNAP',
  'Other Important Information',
  'Mental Status Examination',
  'Risk Assessment',
  'Objective',
  'Subjective',
  'Assessment',
  'Clinical Impressions',
  'Diagnosis',
  'Diagnostic Justification',
  'Plan',
  'Treatment Recommendations',
  'Goals',
  'Interventions',
  'Discharge Plan'
];

/** Alternate headers seen in pasted notes → canonical titles. */
const SECTION_HEADER_ALIASES = {
  'current mental status': 'Mental Status Examination',
  'mental status exam': 'Mental Status Examination',
  'mental status examination': 'Mental Status Examination',
  'mental status': 'Mental Status Examination',
  'mse': 'Mental Status Examination',
  'objective content': 'Objective',
  'other important infor': 'Other Important Information'
};

const HEADER_MATCH_NAMES = [
  ...CANONICAL_INTAKE_SECTIONS,
  'Current Mental Status',
  'Mental Status Exam',
  'Mental Status',
  'MSE',
  'Objective Content',
  'Other Important Infor'
];

/** Sub-headers that should not become their own section or pollute titles. */
const SUBSECTION_SKIP_LINES = new Set([
  'content',
  'data',
  'subjective',
  'objective',
  'assessment',
  'plan',
  'narrative'
]);

/** Standard MSE items (label on one line, value on the next, or "Label: Value"). */
export const MSE_FIELD_LABELS = [
  'Orientation',
  'General Appearance',
  'Dress',
  'Motor Activity',
  'Interview Behavior',
  'Speech',
  'Mood',
  'Affect',
  'Insight',
  'Judgment/Impulse Control',
  'Memory',
  'Attention/Concentration',
  'Thought Process',
  'Thought Content',
  'Perception',
  'Functional Status'
];

function normalizeHeader(key) {
  const s = String(key || '').trim();
  const lower = s.toLowerCase();
  if (SECTION_HEADER_ALIASES[lower]) return SECTION_HEADER_ALIASES[lower];
  const match = CANONICAL_INTAKE_SECTIONS.find((c) => c.toLowerCase() === lower);
  return match || s;
}

function stripSubsectionLead(content) {
  const lines = String(content || '').split('\n');
  while (lines.length && SUBSECTION_SKIP_LINES.has(String(lines[0] || '').trim().toLowerCase())) {
    lines.shift();
  }
  return lines.join('\n').trim();
}

function buildHeaderRegex() {
  const escaped = [...HEADER_MATCH_NAMES]
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(
    `^(?:\\d+[.)\\s-]+)?(?:\\*{1,2})?(${escaped.join('|')})(?:\\*{1,2})?(?:\\s*:\\s*(.*)|\\s*)$`,
    'i'
  );
}

const headerRe = buildHeaderRegex();

const mseFieldRe = new RegExp(
  `^(${MSE_FIELD_LABELS.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*:?\\s*(.*)$`,
  'i'
);

function canonicalMseLabel(raw) {
  const lower = String(raw || '').trim().toLowerCase();
  return MSE_FIELD_LABELS.find((l) => l.toLowerCase() === lower) || String(raw || '').trim();
}

/**
 * Turn label/value MSE lines into "Label: Value" per field.
 */
export function formatMentalStatusContent(content) {
  const lines = String(content || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^current mental status$/i.test(l) && !/^mental status( exam(ination)?)?$/i.test(l));
  const out = [];
  let pending = null;
  for (const line of lines) {
    const m = line.match(mseFieldRe);
    if (m) {
      const label = canonicalMseLabel(m[1]);
      const rest = String(m[2] || '').trim();
      if (rest) {
        out.push(`${label}: ${rest}`);
        pending = null;
      } else {
        pending = label;
      }
      continue;
    }
    if (pending) {
      out.push(`${pending}: ${line}`);
      pending = null;
      continue;
    }
    out.push(line);
  }
  if (pending) out.push(`${pending}:`);
  return out.join('\n').trim();
}

/**
 * Parse ICD-10 diagnosis lines from a diagnosis block or full note.
 * Supports "F41.1 GAD" on one line or code on one line and description on the next.
 * Per-code justifications are preserved; legacy shared text is retained on primary only.
 * @returns {Array<{ code: string, description: string, justification: string, isPrimary: boolean }>}
 */
export function parseIntakeDiagnoses(rawText) {
  return extractDiagnosisEvidence(rawText).diagnoses;
}

/**
 * @returns {{
 *   sections: Array<{ key: string, title: string, content: string, order: number }>,
 *   diagnoses: Array<{ code: string, description: string, justification: string, isPrimary: boolean }>,
 *   diagnosisText: string|null,
 *   sourceOrder: string[]
 * }}
 */
export function parseIntakeSections(rawText) {
  const raw = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!raw) {
    return { sections: [], diagnoses: [], diagnosisText: null, sourceOrder: [] };
  }

  const lines = raw.split('\n');
  const sections = [];
  let currentKey = null;
  let buffer = [];

  const flush = () => {
    if (!currentKey) return;
    let content = buffer.join('\n').trim();
    content = stripSubsectionLead(content);
    if (currentKey === 'Mental Status Examination') {
      content = formatMentalStatusContent(content);
    }
    if (content) {
      sections.push({
        key: currentKey,
        title: currentKey,
        content,
        order: sections.length + 1
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (currentKey) buffer.push('');
      continue;
    }
    const m = trimmed.match(headerRe);
    if (m) {
      flush();
      currentKey = normalizeHeader(m[1]);
      const rest = String(m[2] || '').trim();
      buffer = rest && !SUBSECTION_SKIP_LINES.has(rest.toLowerCase()) ? [rest] : [];
      continue;
    }
    if (!currentKey) {
      currentKey = 'Narrative';
    }
    buffer.push(trimmed);
  }
  flush();

  const merged = [];
  const indexByKey = new Map();
  for (const sec of sections) {
    const existing = indexByKey.get(sec.key);
    if (existing == null) {
      indexByKey.set(sec.key, merged.length);
      merged.push({ ...sec, order: merged.length + 1 });
    } else {
      merged[existing].content = `${merged[existing].content}\n\n${sec.content}`.trim();
    }
  }

  const { diagnoses, unresolved } = extractDiagnosisEvidence(rawText);
  const dxSection = merged.find((s) => /^diagnos/i.test(s.key) && !/justification/i.test(s.key));
  const diagnosisText = dxSection?.content || null;

  return {
    sections: merged.filter((s) => !/^diagnos/i.test(s.key) || /justification/i.test(s.key)),
    diagnoses,
    unresolved,
    diagnosisText,
    sourceOrder: merged.map((s) => s.key)
  };
}

export default { parseIntakeSections, parseIntakeDiagnoses, formatMentalStatusContent, CANONICAL_INTAKE_SECTIONS };
