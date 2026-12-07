// Read-only clinical evidence ownership. Never infer that shared family answers
// belong to child zero, and never use one child's answers to fill another's.
export const ENROLLMENT_CLINICAL_SOURCE_POLICY = 'client-scoped-enrollment-v1';
export const enrollmentObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const positiveId = value => ['string', 'number'].includes(typeof value) && /^\d+$/.test(String(value))
  && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const present = value => value != null && !(typeof value === 'string' && value.trim() === '');
const clinicalPattern = /psc[_-]?\d|phq|gad[_-]?\d|harm|suicid|safety|aggress|health|medical|medication|counsel|psychiatr|therap|reason|concern|goal|gain|helpful|abuse|neglect|trauma|allerg|symptom|presenting|treatment/i;
const administrativePattern = /insurance|payment|billing|consent|acknowledg|signature|hipaa|privacy|token|password/i;
const containers = new Set(['clients', 'responses', 'submission', 'guardian', 'guardianResponses', 'clinicalResponses', 'clinical_responses']);
const idsOn = (bag, includeId = false) => [...new Set([bag?.clientId, bag?.client_id, ...(includeId ? [bag?.id] : [])]
  .filter(value => value != null && value !== '').map(positiveId))];
const comparable = value => typeof value === 'string' ? value.trim() : JSON.stringify(value);
const flatEntries = bag => Object.entries(enrollmentObject(bag)).filter(([key]) => !containers.has(key) && !['clientId', 'client_id', 'id'].includes(key));
const mergeFirst = bags => {
  const merged = {};
  for (const bag of bags) for (const [key, value] of flatEntries(bag)) if (!Object.hasOwn(merged, key)) merged[key] = value;
  return merged;
};
const parseData = value => {
  if (typeof value !== 'string') return enrollmentObject(value);
  try { return enrollmentObject(JSON.parse(value)); } catch { return {}; }
};

export function enrollmentClinicalSource(rawData, context = {}, fields = []) {
  const data = parseData(rawData), responses = enrollmentObject(data.responses);
  const clients = Array.isArray(responses.clients) && responses.clients.length ? responses.clients : Array.isArray(data.clients) ? data.clients : [];
  const roster = Array.isArray(data.clients) ? data.clients : [];
  const linkedIds = (Array.isArray(context.clientIdsForSubmission) ? context.clientIdsForSubmission : []).map(positiveId);
  const target = positiveId(context.targetClientId), primary = positiveId(context.primaryClientId);
  const associated = new Set([...linkedIds, primary].filter(Boolean));
  const declared = clients.map((bag, index) => [...new Set([...idsOn(bag), ...(roster.length === clients.length ? idsOn(roster[index], true) : [])])]);
  const rosterHasIds = roster.some(row => idsOn(row, true).length);
  const explicitPresent = declared.some(ids => ids.length) || rosterHasIds;
  const declaredFlat = declared.flat();
  const explicitConflict = (rosterHasIds && roster.length !== clients.length)
    || declared.some(ids => ids.length > 1 || ids.includes(null)) || new Set(declaredFlat).size !== declaredFlat.length;
  const count = Math.max(clients.length, roster.length, associated.size);
  const multiClient = count > 1;
  let selectedIndex = null;
  if (target && explicitPresent) {
    const matches = declared.map((ids, index) => ids.length === 1 && ids[0] === target ? index : -1).filter(index => index >= 0);
    if (!explicitConflict && matches.length === 1 && (associated.has(target) || context.trustedClientIndex === true)) selectedIndex = matches[0];
  } else if (target && !explicitPresent) {
    const positions = linkedIds.map((id, index) => id === target ? index : -1).filter(index => index >= 0);
    // Enrollment finalization persists/restores association rows in payload order.
    if (context.associationOrderVerified !== false && linkedIds.length === clients.length && linkedIds.every(Boolean) && new Set(linkedIds).size === linkedIds.length
      && positions.length === 1 && (!primary || linkedIds.includes(primary))) selectedIndex = positions[0];
  }
  const trustedIndex = context.trustedClientIndex === true && Number.isInteger(context.clientIndex)
    && context.clientIndex >= 0 && context.clientIndex < clients.length;
  if (selectedIndex === null && trustedIndex && !explicitConflict) {
    const ids = declared[context.clientIndex] || [];
    if (!target || !ids.length || ids.length === 1 && ids[0] === target) selectedIndex = context.clientIndex;
  }
  const singleAssociation = !multiClient && (!target || associated.size === 1 && associated.has(target));
  if (selectedIndex === null && clients.length === 1 && singleAssociation && !explicitConflict) {
    const ids = declared[0] || [];
    if (!target || !ids.length || ids[0] === target) selectedIndex = 0;
  }
  const identityReady = selectedIndex !== null || clients.length === 0 && (singleAssociation || target && associated.has(target));
  const resolvedTarget = target || (selectedIndex !== null ? declared[selectedIndex]?.[0] : null) || (associated.size === 1 ? [...associated][0] : null);
  const child = selectedIndex !== null ? enrollmentObject(clients[selectedIndex]) : {};
  const identity = selectedIndex !== null ? enrollmentObject(roster[selectedIndex] || child) : {};
  const knownClinicalKeys = new Set((Array.isArray(fields) ? fields : []).filter(field => !administrativePattern.test(`${field?.key || ''} ${field?.label || ''}`) && (field?.instrument
    || field?.category === 'clinical' || field?.scope === 'clinical' || clinicalPattern.test(`${field?.key || ''} ${field?.label || ''}`))).map(field => String(field.key)));
  const isClinicalKey = typeof context.isClinicalKey === 'function' ? context.isClinicalKey
    : key => !administrativePattern.test(key) && (knownClinicalKeys.has(key) || clinicalPattern.test(key));
  const hasClinical = bag => flatEntries(bag).some(([key, value]) => isClinicalKey(key) && present(value));
  const childBags = identityReady ? [child, enrollmentObject(child.clinicalResponses), enrollmentObject(child.clinical_responses)] : [];
  const accepted = [], withheld = [];
  const sharedCandidates = [
    { role: 'submission', bag: responses.submission }, { role: 'submission', bag: data.submission },
    { role: 'guardian', bag: responses.guardian }, { role: 'guardian', bag: data.guardianResponses },
    { role: 'guardian', bag: data.guardian }, { role: 'submission', bag: responses }, { role: 'submission', bag: data }
  ];
  for (const entry of sharedCandidates) {
    const bag = enrollmentObject(entry.bag), parentIds = idsOn(bag);
    for (const candidate of [bag, enrollmentObject(bag.clinicalResponses), enrollmentObject(bag.clinical_responses)]) {
      const ids = [...new Set([...parentIds, ...idsOn(candidate)])];
      const explicitMatch = ids.length === 1 && ids[0] !== null && ids[0] === resolvedTarget;
      const unscopedSingle = !ids.length && identityReady && !multiClient;
      if ((identityReady || explicitMatch && associated.has(resolvedTarget) && !explicitConflict) && (explicitMatch || unscopedSingle)) accepted.push({ role: entry.role, bag: candidate });
      else if (hasClinical(candidate) && (!ids.length || ids.includes(null) || ids.length > 1 || !identityReady)) withheld.push(candidate);
    }
  }
  const bags = [...childBags, ...accepted.map(entry => entry.bag)];
  const conflicts = new Set(), first = new Map();
  for (const bag of bags) for (const [key, value] of flatEntries(bag)) {
    if (!isClinicalKey(key) || !present(value)) continue;
    if (first.has(key) && comparable(first.get(key)) !== comparable(value)) conflicts.add(key);
    else if (!first.has(key)) first.set(key, value);
  }
  const unlinkedChildEvidence = !identityReady && clients.some(bag => hasClinical(bag) || hasClinical(bag?.clinicalResponses));
  const sourceReviewRequired = !identityReady || withheld.length > 0 || conflicts.size > 0;
  const notices = [];
  if (!identityReady || withheld.length || unlinkedChildEvidence) notices.push('Some enrollment clinical answers could not be linked unambiguously to this client. They were withheld. Review the original enrollment and client association.');
  if (conflicts.size) notices.push('Conflicting enrollment answers were found for the same clinical question. Review the original responses before interpreting this source.');
  const clientResponses = mergeFirst(childBags);
  const submissionResponses = mergeFirst(accepted.filter(entry => entry.role === 'submission').map(entry => entry.bag));
  const guardianResponses = mergeFirst(accepted.filter(entry => entry.role === 'guardian').map(entry => entry.bag));
  const mergedBag = mergeFirst(bags);
  const attribution = { policy: ENROLLMENT_CLINICAL_SOURCE_POLICY, clientId: resolvedTarget, clientIndex: selectedIndex,
    identityReady, multiClient, sharedAnswersWithheld: withheld.length > 0, conflictingKeys: [...conflicts].sort(), sourceReviewRequired };
  // A clinical-only view deliberately excludes siblings, unscoped shared bags,
  // signatures and payment details. It is not a replacement enrollment record.
  const scopedData = {
    locale: data.locale, formLocale: data.formLocale, intakeForSelf: data.intakeForSelf,
    serviceSubject: data.serviceSubject || submissionResponses.serviceSubject || responses.submission?.serviceSubject || data.submission?.serviceSubject,
    guardianSubmission: data.guardianSubmission,
    clients: selectedIndex !== null ? [Object.fromEntries(Object.entries(identity).filter(([key]) => !['clientId', 'client_id', 'id'].includes(key)))] : [],
    responses: { clients: selectedIndex !== null ? [clientResponses] : [], submission: submissionResponses, guardian: guardianResponses },
    clinicalResponses: mergedBag,
    ...(!multiClient && identityReady && data.smartSchoolRoi ? { smartSchoolRoi: data.smartSchoolRoi } : {})
  };
  return { bags, withheldBags: withheld, clientResponses, submissionResponses, guardianResponses, mergedBag, clientIdentity: identity,
    scopedData, attribution, sourceReviewRequired, sourceNotice: notices.join(' '), identityReady, multiClient, clientIndex: selectedIndex };
}
