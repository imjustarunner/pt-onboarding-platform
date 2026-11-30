import { expect, it } from 'vitest';
import { isAgencyOrganization } from '../agencyOrganization.js';
it('shows coaching and consulting practices with root agencies, rather than other affiliations',()=>{
  for(const organization_type of ['agency','life_coach','consultant'])expect(isAgencyOrganization({organization_type})).toBe(true);
  for(const organization_type of ['school','clinical','learning','program','affiliation','office'])expect(isAgencyOrganization({organization_type})).toBe(false);
  expect(isAgencyOrganization({affiliated_agency_id:2})).toBe(false);
});
