// Chart projection follows the existing complete-answer contract in
// backend/src/services/h0002ScreeningRules.js. It does not change signing or
// billing rules. Item meanings come from the source definition, not its ordinal.
// Reference: https://www.dshs.wa.gov/media/18164/download?inline=
export const PSC17_CUTOFFS = Object.freeze({ total: 15, internalizing: 5, attention: 7, externalizing: 7 });
const DOMAINS = [
  { id: 'internalizing', label: 'Internalizing', expectedItems: 5, max: 10 },
  { id: 'attention', label: 'Attention', expectedItems: 5, max: 10 },
  { id: 'externalizing', label: 'Externalizing', expectedItems: 7, max: 14 }
];
const plain = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
const blank = value => value == null || typeof value === 'string' && ['', '-', '—', '–'].includes(value.trim());
const scalar = value => ['string', 'number'].includes(typeof value);

export function psc17ItemNumber(key) {
  const match = String(key || '').match(/^psc[_-]?0*(\d{1,2})$/i);
  const item = match ? Number(match[1]) : 0;
  return item >= 1 && item <= 17 ? item : null;
}

export function psc17FieldDomain(field) {
  const label = plain(field?.label);
  if (/fidget|sit still|motor|daydream|distract|concentrat|inquiet|quieto|fantasea|distrae|concentrarse/.test(label)) return 'attention';
  if (/sad|unhappy|hopeless|down on|worr|less fun|trist|infeliz|desesperanz|menosprecia|preocupa|divertirse menos/.test(label)) return 'internalizing';
  if (/fight|rules|feelings|teas|blames|belong|share|pelea|reglas|sentimientos|molesta|culpa|pertenecen|compartir/.test(label)) return 'externalizing';
  return null;
}

function meaningScore(value) {
  const label = plain(value);
  if (/^(never|nunca|not at all)(?:\s*\(0\))?$/.test(label)) return 0;
  if (/^(sometimes|a veces|somewhat)(?:\s*\(1\))?$/.test(label)) return 1;
  if (/^(often|a menudo|con frecuencia|very)(?:\s*\(2\))?$/.test(label)) return 2;
  return null;
}

export function parsePsc17Score(value, field = {}) {
  if (field.responseMalformed === true || !scalar(value) || blank(value)) return null;
  const raw = String(value).trim();
  const options = (Array.isArray(field.options) ? field.options : []).filter(option => option && typeof option === 'object');
  const matches = options.filter(option => String(option.value ?? option.label ?? '').trim() === raw);
  if (matches.length > 1) return null;
  if (matches.length === 1) {
    const label = matches[0].label;
    const semantic = meaningScore(label);
    if (semantic !== null) return semantic;
    // An unrecognized declared meaning must not be replaced by its ordinal.
    if (!blank(label) && String(label).trim() !== raw) return null;
  } else {
    const semantic = meaningScore(value);
    if (semantic !== null) return semantic;
  }
  const values = options.map(option => String(option.value ?? '').trim());
  // Bare numeric values require the original unambiguous 0/1/2 schema. A
  // legacy 1/2/3 response without its option definitions remains unknown.
  if (values.length === 3 && ['0', '1', '2'].every(item => values.includes(item)) && /^[012]$/.test(raw)) return Number(raw);
  return null;
}

export function summarizePsc17(section) {
  if (!section) return null;
  const fields = Array.isArray(section.fields) ? section.fields : [];
  const byItem = new Map();
  const unknownKeys = [];
  for (const field of fields) {
    const item = psc17ItemNumber(field?.key);
    if (!item) { unknownKeys.push(String(field?.key || '')); continue; }
    if (!byItem.has(item)) byItem.set(item, []);
    byItem.get(item).push(field);
  }
  const duplicates = [...byItem].filter(([, rows]) => rows.length > 1).map(([item]) => item);
  const items = [...byItem].filter(([, rows]) => rows.length === 1).map(([item, [field]]) => ({
    item, field, score: parsePsc17Score(field.value, field), domain: psc17FieldDomain(field)
  }));
  const valid = items.filter(item => item.score !== null);
  const scored = valid.length;
  const unscored = 17 - scored;
  const malformed = items.filter(item => item.field.responseMalformed === true || !blank(item.field.value) && item.score === null);
  const sourceReviewRequired = section.sourceReviewRequired === true;
  const structuralIssue = duplicates.length > 0 || unknownKeys.length > 0 || sourceReviewRequired;
  const complete = scored === 17 && !structuralIssue;
  const domainGroups = new Map(DOMAINS.map(domain => [domain.id, valid.filter(item => item.domain === domain.id)]));
  const mappingIssue = valid.some(item => !item.domain) || complete && DOMAINS.some(domain => domainGroups.get(domain.id).length !== domain.expectedItems);
  const mappingValid = complete && !mappingIssue;
  const scoreable = complete && mappingValid;
  const total = scoreable ? valid.reduce((sum, item) => sum + item.score, 0) : null;
  const totalElevated = scoreable ? total >= PSC17_CUTOFFS.total : null;
  const subscales = DOMAINS.map(domain => {
    const group = domainGroups.get(domain.id);
    const score = scoreable ? group.reduce((sum, item) => sum + item.score, 0) : null;
    const elevated = scoreable ? score >= PSC17_CUTOFFS[domain.id] : null;
    return { ...domain, score, cutoff: PSC17_CUTOFFS[domain.id], scoreable, elevated,
      answeredItems: group.length, unscoredItems: Math.max(0, domain.expectedItems - group.length),
      statusLabel: scoreable ? elevated ? 'Elevated' : 'Below screening cutoff' : 'Not scored' };
  });
  const anyElevated = scoreable ? totalElevated || subscales.some(sub => sub.elevated) : null;
  const noResponses = !fields.some(field => field?.responseMalformed === true || !blank(field?.value));
  const needsReview = structuralIssue || malformed.length > 0 || mappingIssue;
  const status = needsReview ? 'needs_review' : noResponses ? 'not_completed' : !complete ? 'incomplete' : 'complete';
  const statusLabel = status === 'needs_review' ? 'Needs review' : status === 'not_completed' ? 'Not completed'
    : status === 'incomplete' ? 'Incomplete' : anyElevated ? 'Elevated' : 'Below screening cutoff';
  const completenessLabel = `${scored} of 17 valid answers`;
  let interpretation;
  if (!scoreable) {
    const explanation = needsReview
      ? 'Verify the source, item definitions and response meanings before interpreting this screening.'
      : noResponses ? 'No valid PSC-17 responses are recorded.' : 'Complete or verify the missing answers before interpreting this chart summary.';
    interpretation = `${completenessLabel}. ${explanation}\n\nNo total or subscale interpretation is assigned. Missing answers have not been treated as Never or filled with zero.`;
  } else {
    const scores = subscales.map(sub => `${sub.label}: ${sub.score}/${sub.max} (cutoff ≥${sub.cutoff})`).join('; ');
    interpretation = `Total score: ${total}/34 (cutoff ≥${PSC17_CUTOFFS.total}). ${scores}.\n\n`
      + (anyElevated ? 'At least one screening cutoff is met. Review the responses and concerns when determining follow-up.'
        : 'Scores are below the screening cutoffs. This does not rule out clinical concerns; review the responses and reported concerns when determining follow-up.')
      + '\n\nScreening findings are not a diagnosis.';
  }
  if (section.sourceNotice) interpretation += `\n\n${String(section.sourceNotice)}`;
  return { total, totalMax: 34, totalElevated, anyElevated, cutoffs: PSC17_CUTOFFS, subscales,
    scored, unscored, complete, scoreable, mappingValid, invalid: scored < 14,
    status, statusLabel, completenessLabel, interpretation,
    reviewIssues: { duplicateItems: duplicates, unknownKeys, malformedItems: malformed.map(item => item.item), sourceReviewRequired } };
}
