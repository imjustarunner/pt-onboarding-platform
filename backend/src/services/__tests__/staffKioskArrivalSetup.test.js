import {it,expect} from 'vitest';import {staffKioskArrivalSetup} from '../../utils/staffKioskArrivalSetup.js';
it('distinguishes active client texting numbers from approved employee arrival-text enrollment',()=>{
 const state=staffKioskArrivalSetup({programs:[{registration:{provider:'notifyre',purposes:['care','reminders'],approved:true,numberLinked:true}}],phone:'+17195550100',choices:{kioskArrivals:true},activation:[{purpose:'workforce',status:'active'}],emailChoice:false});
 expect(state.textEnrollmentReady).toBe(false);expect(state.blockers).toContain('This agency’s staff texting program needs approval or sender setup.');expect(state.email).toContain('off');expect(state.notice).toContain('active client texting number alone');
});
it('does not override an opt-out or silently enable email',()=>{
 const state=staffKioskArrivalSetup({phone:'+17195550100',choices:{kioskArrivals:true},paused:true,emailChoice:false});expect(state.blockers.join(' ')).toContain('Choose Yes');expect(state.email).toContain('App only');
});
