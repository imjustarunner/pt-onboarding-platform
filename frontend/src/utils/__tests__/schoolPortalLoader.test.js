import { expect, it } from 'vitest';
import { schoolPortalLoaderLogo } from '../schoolPortalLoader.js';

it.each([
  [{path:'/schoolcarebridge/app/grant'},'app.itsco.health',null],
  [{path:'/app/grant'},'schoolcarebridge.org',null],
  [{path:'/app/grant'},'app.schoolcarebridge.org',null],
  [{path:'/legacy-school/dashboard'},'app.itsco.health',{owner:Symbol()}],
  [{path:'/partner',meta:{schoolCareBridgeEntry:true}},'app.itsco.health',null]
])('uses the SchoolCareBridge logo before tenant branding loads: %j', (route,host,brand)=>{
  expect(schoolPortalLoaderLogo(route,host,brand)).toBe('/assets/schoolcarebridge/icon.png');
});
it('returns to the ordinary agency loader after leaving a school workspace',()=>{
  expect(schoolPortalLoaderLogo({path:'/itsco/admin/clients'},'app.itsco.health',null)).toBeNull();
});
