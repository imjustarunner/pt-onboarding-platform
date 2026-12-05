import {describe,expect,it} from 'vitest';
import {createRouter,createMemoryHistory} from 'vue-router';
import {PUBLIC_CARE_SLUGS,careEntryPath,referralPrivacyPath,safeCareEnrollmentPath} from '../publicCareEntry';
import {publicDomainHistory,publicSitePaths} from '../publicDomainRouting';
import {itscoPublicResponse,itscoSitemap} from '../itscoPublicSeo';
const hosts={itsco:'www.itsco.health',nlu:'nextleveluplcc.com',tisi:'theinnerstrengthinstitute.com',rise:'risereviveco.com',mh4kidz:'mh4kidz.org',kimi:'kimicain.com'};
describe('care website direct entry and navigation',()=>{
 it.each(PUBLIC_CARE_SLUGS)('round-trips clean URLs on %s while retaining the agency on fresh visits',async slug=>{
  const paths=publicSitePaths(hosts[slug]);for(const suffix of ['enroll','make-a-referral','referral']){
   const internal=paths.internal(`/${suffix}?service=counseling`);expect(internal).toBe(`/p/${slug}/${suffix}?service=counseling`);
   const router=createRouter({history:createMemoryHistory(),routes:[{path:`/p/${slug}/enroll`,component:{}},{path:`/p/${slug}/make-a-referral`,component:{}},{path:`/p/${slug}/referral`,redirect:{path:`/p/${slug}/make-a-referral`}}]});await router.push(internal);expect(router.currentRoute.value.path).toBe(`/p/${slug}/${suffix==='referral'?'make-a-referral':suffix}`);expect(paths.clean(`/p/${slug}/${suffix}`)).toBe(`/${suffix}`);
  }
 });
 it('leaves the app host routing unchanged',()=>{const history={location:'/enroll'};expect(publicDomainHistory(history,'app.itsco.health')).toBe(history);});
 it('provides referral page metadata without advertising it in the sitemap',()=>{expect(itscoPublicResponse(hosts.itsco,'/enroll')).toMatchObject({status:200,noindex:false});expect(itscoPublicResponse(hosts.itsco,'/make-a-referral')).toMatchObject({status:200,noindex:true});expect(itscoSitemap()).toContain('/enroll');expect(itscoSitemap()).not.toContain('make-a-referral');expect(itscoSitemap()).not.toContain('<loc>https://www.itsco.health/referral</loc>');});
});
it.each(['/itscoreferrals','/nlureferrals','/innerstrengthreferrals','/referrals/review','/admin/secure-referrals/itsco/uuid','/make-a-referral','/p/nlu/make-a-referral','/referral','/admin/website-referrals/itsco/uuid','/itsco/admin/website-referrals/itsco/uuid'])('excludes referral path from public analytics: %s',path=>expect(referralPrivacyPath(path)).toBe(true));
it.each(['https://attacker.example/join/itsco/counseling','javascript:alert(1)','//attacker.example','/join/itsco/unsupported','/join/other/counseling?private=data'])('does not link an unsafe or unsupported enrollment path: %s',path=>expect(safeCareEnrollmentPath(path)).toBe(''));
it.each(['/join/itsco/evaluation','/join/nlu/learning?program=bridge'])('accepts supported enrollment route syntax: %s',path=>expect(safeCareEnrollmentPath(path)).toBe(path));
it('retains the established enrollment route and referral link paths',()=>{expect(safeCareEnrollmentPath('/join/nlu/tutoring')).toBe('/join/nlu/tutoring');expect(careEntryPath('nlu','referral')).toBe('/p/nlu/make-a-referral');});
