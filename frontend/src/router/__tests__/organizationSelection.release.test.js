// @vitest-environment node
import fs from 'node:fs';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {isLikelyDemoTenant,pickFirstNonDemoTenant,pickOrgSlug} from '../../utils/demoTenant.js';
import {isBookClubAgency,getBookClubParentSlug} from '../../utils/bookClubAgency.js';
import {rememberChosenOrganization,readChosenOrganizationId} from '../../utils/workingOrganization.js';
import {isTenantOrganizationType} from '../../utils/organizationTypes.js';
import {isSchoolCareBridgeOnly} from '../../utils/schoolCareBridgeTenant.js';
const full={id:450,name:'ITSCOLLC',slug:'auricwell-qa-demo',organization_type:'agency'};
const second={id:453,name:'Next Level Up - SYNTHETIC QA',slug:'nlu-qa-demo',organization_type:'agency'};
const schoolOnly={id:456,name:'SchoolCareBridge QA Company',slug:'scb-qa-company',organization_type:'agency',feature_flags:{schoolCareBridgeOnly:true}};
const members=[full,second,schoolOnly];
function defaultSlug({userId=1433,role='provider',current=full,memberships=members}={}){
 const source=fs.readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const start=source.indexOf('const getDefaultOrganizationSlug = () => {');
 const end=source.indexOf('\n/** True when hostname',start);
 expect(start).toBeGreaterThan(0);expect(end).toBeGreaterThan(start);
 // Run the actual router helper, replacing only Pinia access with scoped state.
 return new Function('useAgencyStore','useAuthStore','useBrandingStore','isLikelyDemoTenant','pickFirstNonDemoTenant','pickOrgSlug','isBookClubAgency','getBookClubParentSlug','readChosenOrganizationId','isTenantOrganizationType','isSchoolCareBridgeOnly',source.slice(start,end)+'\nreturn getDefaultOrganizationSlug();')(
  ()=>({currentAgency:current,userAgencies:memberships}),()=>({user:{id:userId,role,agencies:memberships}}),()=>({portalHostPortalUrl:full.slug}),
  isLikelyDemoTenant,pickFirstNonDemoTenant,pickOrgSlug,isBookClubAgency,getBookClubParentSlug,readChosenOrganizationId,isTenantOrganizationType,isSchoolCareBridgeOnly);
}
beforeEach(()=>{const values=new Map();vi.stubGlobal('localStorage',{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)});localStorage.setItem('userAgencies',JSON.stringify(members));});
afterEach(()=>vi.unstubAllGlobals());
it('keeps the explicitly selected authorized QA agency in router defaults after a rapid switch',()=>{
 rememberChosenOrganization(1433,453);
 expect(defaultSlug({current:second})).toBe('nlu-qa-demo');
 expect(defaultSlug({current:full})).toBe('nlu-qa-demo');
});
it('does not reuse a different signed-in user’s saved choice',()=>{
 rememberChosenOrganization(1433,453);
 expect(defaultSlug({userId:1434,current:full})).toBe('auricwell-qa-demo');
});
it('does not route to a saved choice outside current memberships',()=>{
 rememberChosenOrganization(1433,453);
 expect(defaultSlug({current:full,memberships:[full]})).toBe('auricwell-qa-demo');
 rememberChosenOrganization(1433,999);
 expect(defaultSlug({current:full})).toBe('auricwell-qa-demo');
});
it('retains the current school-company context when no explicit full company has been chosen',()=>{
 expect(defaultSlug({current:schoolOnly})).toBe('scb-qa-company');
});
it('retains the school staff portal landing rather than substituting a work tenant',()=>{
 rememberChosenOrganization(1433,453);
 const school={id:451,slug:'auricwell-qa-demo-school',organization_type:'school'};
 expect(defaultSlug({role:'school_staff',current:school,memberships:[school,...members]})).toBe(school.slug);
});
