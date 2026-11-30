// Independent practices are root agencies, not affiliated schools or programs.
export function isAgencyOrganization(org) {
  const type = String(org?.organization_type || org?.organizationType || (org?.affiliated_agency_id ? 'school' : 'agency')).trim().toLowerCase();
  return ['agency', 'life_coach', 'consultant'].includes(type);
}
