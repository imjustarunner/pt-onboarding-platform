import { expect, it } from 'vitest';
import { preservesClientChartScroll, clientAppointmentRoute } from '../clientChartNavigation.js';
it('preserves inline chart selection and subpage scroll without affecting other clients or pages',()=>{
 for(const path of ['/admin/clients/12','/itsco/admin/clients/12']) expect(preservesClientChartScroll({path,query:{encounterId:4}},{path,query:{}})).toBe(true);
 expect(preservesClientChartScroll({path:'/admin/clients/13'},{path:'/admin/clients/12'})).toBe(false);
 expect(preservesClientChartScroll({path:'/dashboard'},{path:'/dashboard'})).toBe(false);
});
it('targets the existing provider appointment modal and preserves agency and provider scope',()=>{
 expect(clientAppointmentRoute({id:1787,provider_user_id:9},{agencyId:2,organizationSlug:'itsco'})).toEqual({path:'/itsco/my-schedule',query:{scheduleMode:'self',scheduleAction:'appointment',scheduleAppointmentId:'1787',scheduleAgencyId:'2',scheduleViewAs:'9'}});
});
