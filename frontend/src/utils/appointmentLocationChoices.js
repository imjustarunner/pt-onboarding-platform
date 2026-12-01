import { serviceLocationDisplay } from './serviceLocationDisplay.js';

// A visit chooses a physical venue. Claim/billing editors retain their separate
// billing identities; a saved appointment retains its original service-location ID.
export function appointmentLocationChoices(locations, selectedId = null) {
  const groups = new Map();
  for (const row of locations) {
    const pos = String(row.placeOfService || row.place_of_service || '').padStart(2, '0');
    const physical = Number(row.physicalOfficeLocationId || row.physical_office_location_id);
    const school = Number(row.schoolOrganizationId || row.school_organization_id) || row.locationKind === 'school' || row.location_kind === 'school' || pos === '03';
    const key = pos === '11' && physical && !school ? `office:${physical}` : `location:${row.id}`;
    if (!groups.has(key) || Number(row.id) === Number(selectedId)) groups.set(key, row);
  }
  return [...groups.values()].map(row => {
    const display = serviceLocationDisplay(row);
    const formatted = String(row.label || '').trim();
    // The booking editor already adds the actual site address. Keep that
    // context when it belongs to the same physical venue, without restoring
    // a different billing alias as the visit location.
    const label = formatted === display || formatted.startsWith(`${display} · `) ? formatted : display;
    return { ...row, label,
      name: String(row.placeOfService || row.place_of_service) === '11' ? display : row.name
    };
  });
}
