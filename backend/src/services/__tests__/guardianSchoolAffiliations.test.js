import { beforeEach, describe, expect, it, vi } from 'vitest';
const execute = vi.hoisted(() => vi.fn());
vi.mock('../../config/database.js', () => ({default:{execute}}));
import {attachGuardianSchoolAffiliations} from '../guardianSchoolAffiliations.service.js';
const client = {client_id:8,organization_id:20,organization_type:'school',organization_name:'Current School',permissions_json:{canViewDocs:true}};
const options = {guardianUserId:4,providerClientIds:[8],documentClientIds:[8],loadStaffRoster:async()=>[],loadConsent:async()=>new Map()};
beforeEach(() => {execute.mockReset().mockResolvedValue([[]]);});
function seed() {
 execute.mockResolvedValueOnce([[{client_id:8,organization_id:20,name:'Current School',is_active:1,is_primary:1},{client_id:8,organization_id:19,name:'Former School',is_active:0,is_primary:0}]])
 .mockResolvedValueOnce([[{client_id:8,organization_id:20,name:'Current Provider',service_day:'Tuesday',is_active:1},{client_id:8,organization_id:19,name:'Previous Provider',service_day:'Monday',is_active:1}]])
 .mockResolvedValueOnce([[{client_id:8,school_organization_id:19,name:'Old Staff',access_level:'roi',is_active:1}]])
 .mockResolvedValueOnce([[{client_id:8,school_organization_id:19,status:'completed',document_id:33,signed_at:'2025-08-01'}]]);
}
describe('guardian school history', () => {
 it('shows an uploaded school logo when only its storage path is configured', async () => {
  execute.mockResolvedValueOnce([[{client_id:8,organization_id:20,name:'Current School',logo_url:null,logo_path:'/uploads/logos/school.png',is_active:1}]]).mockResolvedValue([[]]);
  const [result]=await attachGuardianSchoolAffiliations([client],options);
  expect(result.school_affiliations[0].logo_url).toBe('/api/uploads/logos/school.png');
 });
 it('retains former schools, days, providers and included staff without claiming they are current', async () => {
  seed(); const [result] = await attachGuardianSchoolAffiliations([client],options);
  const former = result.school_affiliations[1];
  expect(former.status).toBe('former');expect(former.providers[0]).toMatchObject({name:'Previous Provider',service_day:'Monday',status:'former'});
  expect(former.staff[0].status).toBe('former');expect(former.roi.document_id).toBe(33);
  expect(execute.mock.calls[3][1]).toEqual([4,8,4,4]);
  expect(execute.mock.calls[3][0]).toContain('s.guardian_user_id=?');
 });
 it('never promotes an inactive primary affiliation back to current', async () => {
  execute.mockResolvedValueOnce([[{client_id:8,organization_id:20,name:'Old School',is_active:0}]]).mockResolvedValue([[]]);
  const [result] = await attachGuardianSchoolAffiliations([client],options);
  expect(result.school_affiliations).toHaveLength(1);expect(result.school_affiliations[0].status).toBe('former');
 });
 it('keeps a legacy primary school visible when the assignment has not been backfilled', async () => {
  execute.mockResolvedValue([[]]);const [result] = await attachGuardianSchoolAffiliations([client],options);
  expect(result.school_affiliations[0]).toMatchObject({name:'Current School',status:'current'});
 });
 it('does not look up school history for restricted or adult-locked relationships', async () => {
  const rows=await attachGuardianSchoolAffiliations([{...client,no_view:true},{...client,guardian_portal_locked:true}],options);
  expect(rows.every(c=>c.school_affiliations.length===0)).toBe(true);expect(execute).not.toHaveBeenCalled();
 });
 it('does not disclose clinical schedule or document links without the corresponding scopes', async () => {
  seed();const [result]=await attachGuardianSchoolAffiliations([client],{guardianUserId:4,loadConsent:options.loadConsent});
  expect(result.school_affiliations.every(s=>s.providers.length===0)).toBe(true);
  expect(result.school_affiliations[1].roi).toBeNull();
    expect(result.school_affiliations[1].staff).toEqual([]);
 });
 it('honors disabled document sharing even when clinical scope is present', async () => {
  seed();const [result]=await attachGuardianSchoolAffiliations([{...client,permissions_json:{canViewDocs:false}}],options);
  expect(result.school_affiliations[1].roi).toBeNull();
    expect(result.school_affiliations[1].staff).toEqual([]);
 });
});

it('uses this guardian’s signed enrollment evidence when no separate signing link exists',async()=>{
 execute.mockResolvedValue([[]]);const loadConsent=vi.fn(async()=>new Map([[8,[{decisions:[{guardianUserId:4,signedAt:'2026-11-12',expired:false},{guardianUserId:5,signedAt:'2026-11-13',expired:false}]}]]]));
 const [row]=await attachGuardianSchoolAffiliations([client],{...options,loadConsent});
 expect(row.school_affiliations[0].roi).toMatchObject({status:'completed',signed_at:'2026-11-12',document_id:null,source:'signed_enrollment'});
 expect(loadConsent).toHaveBeenCalledWith(expect.objectContaining({clientIds:[8],schoolOrganizationId:20}));
});
it('does not claim another guardian’s signature is the current guardian’s release',async()=>{
 execute.mockResolvedValue([[]]);const loadConsent=async()=>new Map([[8,[{decisions:[{guardianUserId:5,signedAt:'2026-11-12',expired:false}]}]]]);
 const [row]=await attachGuardianSchoolAffiliations([client],{...options,loadConsent});expect(row.school_affiliations[0].roi.status).toBe('not_on_file');
});

it('lists current school staff including those without a grant, projecting only family-visible fields', async () => {
  seed();
  const loadStaffRoster=vi.fn(async()=>[
    {first_name:'Sam',last_name:'Example',role_title:'Counselor',effective_access_state:'none',email:'private@example.test'},
    {first_name:'Lee',effective_access_state:'denied',guardian_consent:{decisions:[{guardianName:'Private'}]}},
    {first_name:'Robin',effective_access_state:'roi_docs'}
  ]);
  const [row]=await attachGuardianSchoolAffiliations([client],{...options,loadStaffRoster});
  expect(loadStaffRoster).toHaveBeenCalledTimes(1);
  expect(loadStaffRoster).toHaveBeenCalledWith(expect.objectContaining({clientId:8,schoolOrganizationId:20}));
  expect(row.school_affiliations[0].staff).toEqual([
    {name:'Sam Example',role_title:'Counselor',access_state:'none',status:'current'},
    {name:'Lee',role_title:null,access_state:'denied',status:'current'},
    {name:'Robin',role_title:null,access_state:'roi_docs',status:'current'}
  ]);
});
it.each([{learningOnly:true,serviceAgencyIds:[2]},{serviceKinds:['counseling'],serviceAgencyIds:[9]},{billingOnly:true},{relationshipRevoked:true}])('hides school details from restricted relationships',async permissions_json=>{
 const [row]=await attachGuardianSchoolAffiliations([{...client,agency_id:2,permissions_json}],options);
 expect(row.school_affiliations).toEqual([]);expect(execute).not.toHaveBeenCalled();
});

it('shows only public provider presentation for a visible actual school appointment assignment',async()=>{
 execute.mockImplementation(async sql=>{
  if(sql.includes('FROM client_organization_assignments'))return [[{client_id:8,organization_id:20,name:'Current School',is_active:1}]];
  if(sql.includes('SELECT DISTINCT ap.client_id'))return [[{client_id:8,organization_id:20,provider_user_id:12,is_active:1,name:'Taylor Provider',agency_slug:'synthetic'}]];
  if(sql.includes('u.credential,u.title,u.profile_photo_path'))return [[{id:12,credential:'LPC',title:'Counselor',profile_photo_path:'uploads/profiles/provider.png',public_blurb:'Public school biography',email:'never disclose'}]];
  return [[]];
 });
 const [row]=await attachGuardianSchoolAffiliations([client],options);
 expect(row.school_affiliations[0].providers[0]).toMatchObject({id:12,name:'Taylor Provider',credential:'LPC',bio:'Public school biography'});
 expect(row.school_affiliations[0].providers[0].photo_url).toContain('uploads/profiles/provider.png');
 expect(JSON.stringify(row)).not.toContain('never disclose');
});
