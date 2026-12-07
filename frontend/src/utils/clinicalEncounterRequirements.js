/** Provider-confirmed attendance, shared by the writer, review and signing. */
export function clinicalClientPresent(metadata = {}) {
  const context = metadata.narrivaContext || {};
  const chart = metadata.structuredChart || {};
  const encounter = metadata.sessionContext || metadata;
  const participants = String(encounter.participants || chart.participantsMode || chart.participants || metadata.participants || '').trim();
  if (/without client|client (?:not present|absent)|others.*not present|guardian only|parent only|collateral only/i.test(participants)) return false;
  if (/\bclient\b/i.test(participants)) return true;
  if (typeof context.clientPresent === 'boolean') return context.clientPresent;
  if (typeof chart.patientPresent === 'boolean') return chart.patientPresent;
  return null;
}

export function mentalStatusOmissionReason({ serviceCode, clientPresent, skipped = false, reason = '' } = {}) {
  const code = String(serviceCode || '').trim().toUpperCase();
  if (/^H\d{4}$/.test(code)) return `Not performed for ${code}.`;
  if (clientPresent === false) return 'Client was not present; a mental status examination was not performed.';
  if (!skipped && !reason) return null;
  if (reason && !/^(?:90791|skipped)$/i.test(String(reason).trim())) return String(reason);
  return 'Not assessed; the reason was not recorded in this signed version.';
}

export function clinicalServiceRequirements({serviceCode, assessmentKind, clientPresent} = {}) {
  const code = String(serviceCode || '').trim().toUpperCase();
  const assessment = ['90791','H0031'].includes(code);
  const initialAssessment = assessment && assessmentKind !== 'additional';
  const planning = code === 'H0032';
  const screening = code === 'H0002';
  const outreach = ['H0023','H0025'].includes(code);
  const crisis = ['H2011','90839','90840'].includes(code);
  const administrativeClinical = planning || screening || outreach || crisis || assessmentKind === 'additional';
  return {
    assessment, initialAssessment, planning, screening, outreach,
    clientPresent, directAssessment:clientPresent !== false,
    requireDiagnosis:!['H0031','H0032','H0002','H0023','H0025'].includes(code),
    requireParticipation:!assessment && !administrativeClinical && clientPresent !== false,
    requireProgress:!assessment && !administrativeClinical,
    requireExistingGoals:!assessment && !administrativeClinical,
    actionLabel:assessment ? 'assessment activities' : planning ? 'treatment planning activities' : screening ? 'screening activities' : outreach ? 'outreach or coordination activities' : 'service actions and interventions'
  };
}

/** Preserve the signed version or documented encounter. Older unsigned notes may
 * inherit the actual booked site. A billing office and a POS code do not name it. */
export function documentedServiceLocation(metadata = {}, session = {}, revision = {}) {
  let booked = session.metadata_json;
  if (typeof booked === 'string') {
    try { booked = JSON.parse(booked); } catch { booked = {}; }
  }
  const chart = metadata.structuredChart || {};
  const context = metadata.sessionContext || {};
  const selectedSite = [chart, context].find(item => Object.hasOwn(item, 'serviceLocationId') && item.serviceLocationId != null);
  const differentSite = selectedSite && Number(selectedSite.serviceLocationId) !== Number(session.service_location_id);
  const explicit = [chart.locationLabel, context.locationLabel, metadata.locationLabel, chart.locationSnapshot?.name].find(isDocumentedLocation);
  const scheduled = [booked?.sessionContext?.locationLabel, booked?.locationLabel, booked?.locationSnapshot?.name,
    session.location_label, session.location_name].find(isDocumentedLocation);
  const label = explicit || (!differentSite && scheduled);
  const documentedId = [chart, context].find(item => Object.hasOwn(item, 'serviceLocationId') && (item.serviceLocationId || explicit));
  return {
    locationLabel: Object.hasOwn(revision, 'locationLabel') ? revision.locationLabel :
      context.locationCleared ? '' : label || '',
    placeOfService: Object.hasOwn(revision, 'placeOfService') ? revision.placeOfService :
      chart.placeOfService || context.placeOfService || metadata.placeOfService || booked?.sessionContext?.placeOfService ||
      booked?.locationSnapshot?.placeOfService || session.place_of_service || '',
    serviceLocationId: Object.hasOwn(revision, 'serviceLocationId') ? revision.serviceLocationId :
      documentedId ? documentedId.serviceLocationId : session.service_location_id || null,
    clientLocationDescription: metadata.narrivaContext?.clientLocationDescription || '',
    clientPresent: typeof revision.patientPresent === 'boolean' ? revision.patientPresent : clinicalClientPresent(metadata)
  };
}

export function isDocumentedLocation(value) {
  return typeof value === 'string' && !!value.trim()
    && !/^(?:(?:POS\s*)?\d{1,2}|service location needs review|unknown|not confirmed|[—–-])$/i.test(value.trim());
}

export function clinicalLocationIssues({ locationLabel, placeOfService, clientPresent, clientLocationDescription } = {}) {
  const issues = [];
  if (!isDocumentedLocation(locationLabel)) {
    issues.push({ code: 'location', field: 'location', section: 'Encounter details',
      message: 'Select the service location in Encounter details before signing.' });
  }
  if (clientPresent !== false && String(placeOfService) === '02' && !String(clientLocationDescription || '').trim()) {
    issues.push({ code: 'client_location', field: 'clientLocation', section: 'Encounter details',
      message: 'Describe where the client participated during the telehealth session away from home.' });
  }
  return issues;
}
