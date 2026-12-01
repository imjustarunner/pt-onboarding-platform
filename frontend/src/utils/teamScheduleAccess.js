export function canBrowseTeamSchedules(user) {
  return ['super_admin', 'admin', 'assistant_admin', 'support', 'staff', 'provider', 'provider_plus', 'supervisor', 'clinical_practice_assistant', 'intern', 'intern_plus', 'facilitator', 'tutor', 'clinician'].includes(String(user?.role || '').toLowerCase());
}

export function directoryScheduleOptions(staff, agencyId) {
  return (staff || []).map(person => ({ id: Number(person.id), first_name: person.displayName || '', last_name: '', email: person.workEmail || '', agency_ids: String(agencyId) }));
}

/** Defense in depth: the peer calendar renders only these fixed labels. */
export function peerActivityLabel(block) {
  return { session: 'Session', meeting: 'Meeting' }[block?.activityType] || 'Busy';
}

/** Merge authorized organization directories, deduplicating dual memberships. */
export async function loadScheduleDirectory(api, agencyIds) {
  const ids = [...new Set((agencyIds || []).map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
  const people = new Map(), failedAgencyIds = [];
  for (let offset = 0; offset < ids.length; offset += 4) {
    const batch = ids.slice(offset, offset + 4);
    const results = await Promise.allSettled(batch.map(agencyId => api.get('/staff/directory', { params: { agencyId, activeOnly: true, schedulePicker: true }, skipGlobalLoading: true })));
    results.forEach((result, index) => {
      const agencyId = batch[index];
      if (result.status === 'rejected') { failedAgencyIds.push(agencyId); return; }
      for (const person of directoryScheduleOptions(result.value.data.staff, agencyId)) {
        const prior = people.get(person.id);
        people.set(person.id, { ...person, agency_ids: [...new Set([...(prior?.agency_ids || '').split(',').filter(Boolean), String(agencyId)])].join(',') });
      }
    });
  }
  return { people: [...people.values()], failedAgencyIds };
}
