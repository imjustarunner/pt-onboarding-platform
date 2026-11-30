import { expect, it } from 'vitest';
import { resolveFamilyPortalOrganization, familyPortalDashboardPath, familyPortalClients, familyProfileHasRecordAccess, familyProfilesLearningOnly } from '../familyPortalContext';
const school = { id: 2, slug: 'school', organization_type: 'school' };
const tenant = { id: 1, slug: 'itsco', organization_type: 'agency' };
const tutoring = { id: 3, portal_url: 'tutoring', organization_type: 'learning' };
it('keeps the invited main tenant even when a school is the first membership', () => {
  expect(resolveFamilyPortalOrganization([school, tutoring, tenant], 'itsco')).toEqual(tenant);
  expect(familyPortalDashboardPath(tenant)).toBe('/itsco/guardian?portal=itsco');
});
it('selects the distinct tutoring experience', () => {
  expect(resolveFamilyPortalOrganization([tenant, tutoring], 'tutoring')).toEqual(tutoring);
  expect(familyPortalDashboardPath(tutoring)).toBe('/tutoring/guardian?portal=tutoring');
});
it('never uses an unlinked organization or school as the care portal', () => {
  expect(resolveFamilyPortalOrganization([school, tenant], 'other-tenant')).toBeNull();
  expect(resolveFamilyPortalOrganization([school, tenant], 'school')).toBeNull();
});

it('keeps clients in the invited tenant or tutoring organization', () => {
  const clients = [{ client_id: 1, agency_id: 1, organization_id: 2 }, { client_id: 2, agency_id: 1, organization_id: 3 }, { client_id: 3, agency_id: 9, organization_id: 8 }];
  expect(familyPortalClients(clients, tenant).map(c => c.client_id)).toEqual([1, 2]);
  expect(familyPortalClients(clients, tutoring).map(c => c.client_id)).toEqual([2]);
});

it('uses server relationship restrictions when deciding whether records may be preloaded', () => {
 expect(familyProfileHasRecordAccess(null)).toBe(false);
 expect(familyProfileHasRecordAccess({client_id:1,no_view:true})).toBe(false);
 expect(familyProfileHasRecordAccess({client_id:1,guardian_portal_locked:true})).toBe(false);
 expect(familyProfileHasRecordAccess({client_id:1,no_view:false,guardian_portal_locked:false})).toBe(true);
});
it('uses learning-only presentation only when every authorized service context is learning',()=>{
 expect(familyProfilesLearningOnly([{client_type:'learning'},{client_type:'tutoring'}])).toBe(true);
 expect(familyProfilesLearningOnly([{client_type:'learning',services:[{service_kind:'tutoring'},{service_kind:'counseling'}]}])).toBe(false);
 expect(familyProfilesLearningOnly([{client_type:'learning',care_contexts:[{services:[{service_kind:'tutoring'}]},{services:[{service_kind:'counseling'}]}]}])).toBe(false);
 expect(familyProfilesLearningOnly([{client_type:'clinical'},{client_type:'learning'}])).toBe(false);
 expect(familyProfilesLearningOnly([{}])).toBe(false);expect(familyProfilesLearningOnly([])).toBe(false);
});

it('selects the family service agency from authorized care contexts without granting a staff membership',async()=>{
 const {familyCareAgencies}=await import('../familyPortalContext');
 const profiles=[{client_id:2271,agency_id:450,care_contexts:[{agency_id:450,agency_slug:'auricwell-qa-demo'},{agency_id:453,agency_slug:'nlu-qa-demo',services:[{id:1043,service_kind:'tutoring'}]}]}];
 const agencies=familyCareAgencies(profiles),chosen=resolveFamilyPortalOrganization(agencies,'nlu-qa-demo');
 expect(chosen.id).toBe(453);expect(familyPortalDashboardPath(chosen)).toBe('/nlu-qa-demo/guardian?portal=nlu-qa-demo');
 expect(resolveFamilyPortalOrganization(agencies,'unrelated')).toBeNull();
});

it('groups reviewed agency charts as one child without combining their permissions or namesakes',async()=>{
 const {familyPeople}=await import('../familyPortalContext.js');
 const profiles=[{client_id:1,full_name:'QA Child',caseload_identity:'reviewed-id',agency_id:2,no_view:true},
  {client_id:2,full_name:'QA Child',caseload_identity:'reviewed-id',agency_id:6,no_view:false},
  {client_id:3,full_name:'QA Child',agency_id:2,no_view:true}];
 const people=familyPeople(profiles,2);expect(people).toHaveLength(2);expect(people[0].charts).toHaveLength(2);expect(people[0].person).toBe(profiles[1]);
 expect(people[0].charts[0].no_view).toBe(true);expect(people[0].charts[1].no_view).toBe(false);
 expect(people[1].charts.map(row=>row.client_id)).toEqual([3]);
});
