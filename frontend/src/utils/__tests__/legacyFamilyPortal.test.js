import {it,expect} from 'vitest';
import {legacyFamilyPortalDestination} from '../legacyFamilyPortal.js';
const input=fullPath=>({hostname:'app.itsco.health',fullPath});
it.each(['/guardian?panel=appointments&clientId=22&appointmentId=44&serviceId=7#details','/itsco/guardian?panel=messages&threadId=7'])('recovers an already sent family link %s',path=>{
 expect(legacyFamilyPortalDestination(input(path))).toBe('https://auricwell.com/itsco'+path.replace(/^\/itsco(?=\/)/,''));
});
it('recovers a family link after the legacy app has already redirected it to login',()=>{
 expect(legacyFamilyPortalDestination(input('/login?redirect=%2Fguardian%3Fpanel%3Dappointments%26clientId%3D22'))).toBe('https://auricwell.com/itsco/guardian?panel=appointments&clientId=22');
});
it.each(['guardian','client_guardian','client'])('keeps an authenticated %s on the family destination',role=>{
 expect(legacyFamilyPortalDestination({...input('/guardian'),authenticated:true,role})).toBe('https://auricwell.com/itsco/guardian');
});
it.each(['provider','admin','super_admin','school_staff',null])('preserves the authenticated %s staff/preview workspace',role=>{
 expect(legacyFamilyPortalDestination({...input('/guardian'),authenticated:true,role})).toBeNull();
});
it.each(['/login','/dashboard','/some-school/guardian','/guardian?previewMode=superadmin','/guardian?portal=other-tenant','/login?redirect=https%3A%2F%2Fevil.example%2Fguardian','//evil.example/guardian','/guardian\\evil.example'])('does not redirect a staff, preview, other tenant or unsafe path %s',path=>{
 expect(legacyFamilyPortalDestination(input(path))).toBeNull();
});
it('does not loop on AuricWell or retarget learning and school hosts',()=>{
 for(const hostname of ['auricwell.com','app.nextleveluplcc.com','schoolcarebridge.com'])expect(legacyFamilyPortalDestination({...input('/guardian'),hostname})).toBeNull();
});
