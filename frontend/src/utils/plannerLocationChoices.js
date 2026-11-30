import { serviceLocationDisplay } from './serviceLocationDisplay.js';
const text = value => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
// Combine only equivalent configurations. Different office, address, credentialing
// or modifier rules remain selectable, even when the display names were identical.
export function plannerLocationChoices(locations, {selectedId, preferredId} = {}) {
  const groups = new Map();
  for (const location of locations) {
    const pos = String(location.placeOfService).padStart(2, '0');
    const key = JSON.stringify([pos, ['02', '10'].includes(pos) ? '' : text(location.name),
      location.schoolId || null, location.officeId || null, location.billingOfficeId || null,
      text(location.street_address), text(location.city), text(location.state), text(location.postalCode),
      text(location.defaultModifiers), !!location.requiresCredentialing, text(location.locationKind)]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(location);
  }
  const choices = [...groups.values()].map(group => {
    const location = group.find(item => item.id === selectedId) || group.find(item => item.id === preferredId)
      || [...group].sort((a,b) => a.id-b.id)[0];
    const label = serviceLocationDisplay(location, {buildingName: location.billing_office_name});
    return {id: location.id, label, location, searchText: [location.name, location.billing_office_name, location.city].filter(Boolean).join(' ')};
  });
  const labels = choices.map(choice => choice.label);
  for (const choice of choices) {
    if (labels.filter(label => label === choice.label).length > 1) {
      const detail = [choice.location.billing_office_name, choice.location.street_address, choice.location.city].filter(Boolean).join(' · ');
      choice.label += detail ? ` · ${detail}` : '';
      // Keep distinct configuration IDs identifiable rather than silently substituting billing rules.
      if (choices.some(other => other !== choice && other.label === choice.label)) choice.label += ` · Location ${choice.id}`;
    }
  }
  return choices.sort((a,b) => a.label.localeCompare(b.label));
}
