/**
 * Canonical PSC-17 + written clinical/intake normalization and projection
 * for paper enrollment packets.
 *
 * Uses the exact `psc_1`..`psc_17` keys and published item wording from
 * `validatedClinicalScreens.en.js` so paper-packet PSC-17 entries score and
 * display identically to digital intake submissions on the Client Clinical tab.
 */

import { PSC17_ITEMS } from '../data/validatedClinicalScreens.en.js';

export const PSC17_OPTION_LABELS = Object.freeze({
  '0': 'Never',
  '1': 'Sometimes',
  '2': 'Often'
});

const ATTENTION_KEYS = ['psc_1', 'psc_2', 'psc_3', 'psc_4', 'psc_7'];
const INTERNALIZING_KEYS = ['psc_5', 'psc_6', 'psc_9', 'psc_10', 'psc_11'];
const EXTERNALIZING_KEYS = ['psc_8', 'psc_12', 'psc_13', 'psc_14', 'psc_15', 'psc_16', 'psc_17'];

export const PSC17_CUTOFFS = Object.freeze({
  attention: 7,
  internalizing: 5,
  externalizing: 7,
  total: 15
});

function normalizePscValue(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === '0' || s === 'never') return '0';
  if (s === '1' || s === 'sometimes') return '1';
  if (s === '2' || s === 'often') return '2';
  return null;
}

function normalizeYesNo(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'yes' || s === 'y' || s === 'true') return 'Yes';
  if (s === 'no' || s === 'n' || s === 'false') return 'No';
  if (s === 'n/a' || s === 'na' || s === 'not applicable') return 'N/A';
  return String(raw).trim().slice(0, 64) || null;
}

function cleanText(raw, max = 2000) {
  const s = String(raw ?? '').trim();
  return s ? s.slice(0, max) : null;
}

export function scorePaperPsc17(responses = {}) {
  const normalized = {};
  let answeredCount = 0;
  for (const [key] of PSC17_ITEMS) {
    const val = normalizePscValue(responses?.[key]);
    if (val !== null) {
      normalized[key] = val;
      answeredCount += 1;
    }
  }
  const sum = (keys) => {
    let total = 0;
    let count = 0;
    for (const k of keys) {
      if (normalized[k] !== undefined) {
        total += Number(normalized[k]);
        count += 1;
      }
    }
    return { score: count === keys.length ? total : null, answered: count, totalItems: keys.length };
  };

  const attention = sum(ATTENTION_KEYS);
  const internalizing = sum(INTERNALIZING_KEYS);
  const externalizing = sum(EXTERNALIZING_KEYS);
  const complete = answeredCount === PSC17_ITEMS.length;
  const totalScore = complete
    ? attention.score + internalizing.score + externalizing.score
    : null;

  return {
    responses: normalized,
    answeredCount,
    totalItems: PSC17_ITEMS.length,
    complete,
    attention: {
      ...attention,
      cutoff: PSC17_CUTOFFS.attention,
      elevated: attention.score !== null ? attention.score >= PSC17_CUTOFFS.attention : null
    },
    internalizing: {
      ...internalizing,
      cutoff: PSC17_CUTOFFS.internalizing,
      elevated: internalizing.score !== null ? internalizing.score >= PSC17_CUTOFFS.internalizing : null
    },
    externalizing: {
      ...externalizing,
      cutoff: PSC17_CUTOFFS.externalizing,
      elevated: externalizing.score !== null ? externalizing.score >= PSC17_CUTOFFS.externalizing : null
    },
    total: {
      score: totalScore,
      cutoff: PSC17_CUTOFFS.total,
      elevated: totalScore !== null ? totalScore >= PSC17_CUTOFFS.total : null
    }
  };
}

export function normalizePaperClinicalData({ psc17 = null, clinicalIntake = null } = {}) {
  const scoredPsc = psc17 && typeof psc17 === 'object' ? scorePaperPsc17(psc17) : null;
  const ci = clinicalIntake && typeof clinicalIntake === 'object' ? clinicalIntake : {};
  const normalizedIntake = {
    physicalAbuse: normalizeYesNo(ci.physicalAbuse ?? ci.physical_abuse),
    neglect: normalizeYesNo(ci.neglect),
    emotionalAbuse: normalizeYesNo(ci.emotionalAbuse ?? ci.emotional_abuse),
    abuseExplain: cleanText(ci.abuseExplain ?? ci.abuse_explain ?? ci.physical_followup, 2000),
    concernDuration: cleanText(ci.concernDuration ?? ci.concern_duration, 1000),
    counselingGoals: cleanText(ci.counselingGoals ?? ci.counseling_goals ?? ci.gain, 2000),
    helpfulInPast: cleanText(ci.helpfulInPast ?? ci.helpful_in_past ?? ci.helpful, 2000),
    additionalNotes: cleanText(ci.additionalNotes ?? ci.additional_notes ?? ci.anything, 2000)
  };

  const hasIntake = Object.values(normalizedIntake).some(Boolean);
  const hasPsc = Boolean(scoredPsc && scoredPsc.answeredCount > 0);
  if (!hasPsc && !hasIntake) return null;

  return {
    psc17: hasPsc ? scoredPsc : null,
    clinicalIntake: hasIntake ? normalizedIntake : null,
    updatedAt: new Date().toISOString()
  };
}

/**
 * Project paper-packet clinical data into the exact section format returned by
 * `GET /api/clients/:id/clinical-responses` so the Client Clinical tab and
 * `summarizePsc17` render paper-packet entries identically to digital intakes.
 */
export function buildPaperPacketClinicalSections(clinicalData = null) {
  if (!clinicalData || typeof clinicalData !== 'object') return [];
  const sections = [];

  const pscResponses = clinicalData.psc17?.responses || (clinicalData.psc17 && !clinicalData.psc17.responses ? clinicalData.psc17 : null);
  if (pscResponses && typeof pscResponses === 'object') {
    const pscFields = [];
    for (const [key, label] of PSC17_ITEMS) {
      const val = normalizePscValue(pscResponses[key]);
      if (val === null) continue;
      pscFields.push({
        key,
        label,
        value: PSC17_OPTION_LABELS[val],
        rawValue: val,
        numericValue: Number(val),
        source: 'paper_packet'
      });
    }
    if (pscFields.length) {
      sections.push({
        title: 'PSC-17 Behavioral Assessment',
        fields: pscFields,
        scoreable: true,
        source: 'paper_packet'
      });
    }
  }

  const ci = clinicalData.clinicalIntake || {};
  const traumaFields = [];
  if (ci.physicalAbuse) traumaFields.push({ key: 'physical_abuse', label: 'Physical Abuse', value: ci.physicalAbuse });
  if (ci.neglect) traumaFields.push({ key: 'neglect', label: 'Neglect', value: ci.neglect });
  if (ci.emotionalAbuse) traumaFields.push({ key: 'emotional_abuse', label: 'Emotional Abuse', value: ci.emotionalAbuse });
  if (ci.abuseExplain) traumaFields.push({ key: 'physical_followup', label: 'Abuse / Neglect Explanation', value: ci.abuseExplain });
  if (traumaFields.length) {
    sections.push({ title: 'Trauma / Abuse History', fields: traumaFields, source: 'paper_packet' });
  }

  const goalsFields = [];
  if (ci.concernDuration) goalsFields.push({ key: 'concern_duration', label: 'How Long Has This Been a Concern?', value: ci.concernDuration });
  if (ci.counselingGoals) goalsFields.push({ key: 'gain', label: 'Goals / What They Hope to Gain from Counseling', value: ci.counselingGoals });
  if (ci.helpfulInPast) goalsFields.push({ key: 'helpful', label: 'What Has Been Helpful in the Past', value: ci.helpfulInPast });
  if (goalsFields.length) {
    sections.push({ title: 'Counseling Goals', fields: goalsFields, source: 'paper_packet' });
  }

  const additionalFields = [];
  if (ci.additionalNotes) additionalFields.push({ key: 'anything', label: 'Anything Else to Know', value: ci.additionalNotes });
  if (additionalFields.length) {
    sections.push({ title: 'Additional / Medical Notes', fields: additionalFields, source: 'paper_packet' });
  }

  return sections;
}
