import { enrollmentClinicalSource } from './enrollmentClinicalSource.js';
// Read-only PSC evidence projection. Never fill a child's unanswered items
// from a sibling or from an enrollment-level bag with ambiguous ownership.
const itemNumber = key => {
  const match = String(key || '').match(/^psc[_-]?0*(\d{1,2})$/i);
  const number = match ? Number(match[1]) : 0;
  return number >= 1 && number <= 17 ? number : null;
};
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const hasValue = value => value !== null && value !== undefined && String(value).trim() !== '';
const pscEntries = bag => Object.entries(object(bag)).filter(([key]) => itemNumber(key));
const containsPsc = bag => pscEntries(bag).some(([, value]) => hasValue(value)) || pscEntries(object(bag).clinicalResponses).some(([, value]) => hasValue(value));

function safeOptions(field) {
  if (!Array.isArray(field?.options)) return undefined;
  return field.options.flatMap(option => {
    const candidate = typeof option === 'string' || typeof option === 'number' ? { value: option, label: String(option) } : option;
    if (!candidate || !['string', 'number'].includes(typeof (candidate.value ?? candidate.label)) || typeof candidate.label !== 'string') return [];
    return [{ value: candidate.value ?? candidate.label, label: candidate.label }];
  });
}

export function projectClientPscFields({ data, source, targetClientId, clientIdsForSubmission = [], primaryClientId,
  clientIndex, trustedClientIndex = false, sourceFields = [] } = {}) {
  const scoped = source || enrollmentClinicalSource(data, { targetClientId, clientIdsForSubmission, primaryClientId,
    clientIndex, trustedClientIndex, isClinicalKey: key => itemNumber(key) !== null }, sourceFields);
  const scopedBags = scoped.bags;
  const ambiguousShared = scoped.withheldBags.some(containsPsc);
  const ambiguousChild = !scoped.identityReady;

  const definitions = (Array.isArray(sourceFields) ? sourceFields : []).filter(field => itemNumber(field?.key));
  const selected = new Map();
  const conflictingItems = new Set();
  for (const bag of scopedBags) {
    for (const [key, value] of pscEntries(bag)) {
      const item = itemNumber(key);
      if (selected.has(item)) {
        const earlier = selected.get(item).value;
        const malformed = value != null && !['string', 'number'].includes(typeof value);
        if (malformed || hasValue(earlier) && hasValue(value) && earlier !== String(value).trim()) conflictingItems.add(item);
        continue;
      }
      const exact = definitions.filter(field => String(field.key) === key);
      const compatible = definitions.filter(field => itemNumber(field.key) === item);
      const candidates = exact.length ? exact : compatible;
      const definition = candidates.length === 1 ? candidates[0] : null;
      const options = safeOptions(definition);
      selected.set(item, { key, label: definition?.label || `PSC item ${item}`,
        value: value === null || value === undefined ? '' : String(value).trim(),
        ...(value != null && !['string', 'number'].includes(typeof value) ? { responseMalformed: true } : {}),
        ...(options !== undefined ? { options } : {}) });
    }
  }
  const fields = [...selected].sort(([a], [b]) => a - b).map(([, field]) => field);
  const answered = fields.filter(field => hasValue(field.value)).length;
  const ambiguousSource = answered < 17 && (ambiguousShared || ambiguousChild);
  const sourceReviewRequired = conflictingItems.size > 0 || ambiguousSource;
  const notices = [];
  if (ambiguousShared || ambiguousChild) notices.push('Some enrollment screening answers could not be linked unambiguously to this client. They were not added to this summary. Review the original enrollment and client association.');
  if (conflictingItems.size) notices.push('Conflicting enrollment answers were found for the same screening item. Review the original responses before interpreting this screening.');
  return { fields, sourceReviewRequired, sourceNotice: notices.join(' '), conflictingItems: [...conflictingItems].sort((a, b) => a - b), sourceAttribution: scoped.attribution };
}
