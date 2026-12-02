import {it,expect,vi} from 'vitest';
import {clinicalFamilyPortalContent} from '../../utils/familyPortalLinks.js';
import {appointmentPortalActionHtml} from '../../utils/appointmentEmailContent.js';
import {standardizeEmailButtons} from '../../utils/emailActionButton.js';
import {renderPortalEmail} from '../portalEmailBranding.service.js';
import {buildCancellationNotification} from '../appointmentCancellationNotification.service.js';
import {buildScheduleNoticeMessage} from '../scheduleNoticeMessage.service.js';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
const context={clinical:true,portal:{id:2,slug:'itsco'},url:path=>'https://auricwell.com/itsco/'+path};
const old='https://app.itsco.health/guardian?panel=appointments&clientId=22&appointmentId=44&serviceId=7#details';
const current=old.replace('https://app.itsco.health/','https://auricwell.com/itsco/');
const brand={clinical:true,name:'Synthetic Care',displayName:'AuricWell Notifications',replyTo:'support@example.test',products:[]};
it('repairs the exact old cancellation link in both HTML and plain text while keeping appointment context',()=>{
 const html=`<p>Review the latest options: <a href="${old.replaceAll('&','&amp;')}">Appointments</a></p>`;
 const result=clinicalFamilyPortalContent({text:`Review the latest options: ${old}`,html},context);
 expect(result.text).toBe(`Review the latest options: ${current}`);expect(result.html).toContain(current.replaceAll('&','&amp;'));expect(result.html).not.toContain('app.itsco.health');
});
it.each(['guardian','guardian/appointments/44/join','client-dashboard','new_account/synthetic-token'])('keeps a clinical %s destination on AuricWell',path=>{
 const result=clinicalFamilyPortalContent({text:`https://app.itsco.health/itsco/${path}?portal=itsco`},context);
 expect(result.text).toBe(`https://auricwell.com/itsco/${path}?portal=itsco`);
});
it('repairs a portal-scoped family login while preserving its redirect',()=>{
 const query='?portal=itsco&redirect=%2Fitsco%2Fguardian%3Fpanel%3Dappointments';
 expect(clinicalFamilyPortalContent({text:'https://app.itsco.health/login'+query},context).text).toBe('https://auricwell.com/itsco/login'+query);
});
it.each(['https://app.itsco.health/dashboard','https://app.itsco.health/login','https://app.itsco.health/some-school/login','https://meet.google.com/abc-defg-hij','https://app.nextleveluplcc.com/guardian','https://app.itsco.health/other-tenant/guardian','https://app.itsco.health/guardian?portal=other-tenant'])('preserves unrelated destination %s',url=>{
 expect(clinicalFamilyPortalContent({text:url,html:`<a href="${url}">Open</a>`},context)).toMatchObject({text:url,html:`<a href="${url}">Open</a>`});
});
it('keeps learning portal routing unchanged',()=>{
 expect(clinicalFamilyPortalContent({text:old},{...context,clinical:false}).text).toBe(old);
});
it('preserves a readable primary button and visible fallback through actual portal framing',()=>{
 const html=renderPortalEmail({brand,html:standardizeEmailButtons(appointmentPortalActionHtml({url:current}),'#123456')});
 expect(html).toContain('data-appointment-action="primary"');expect(html).toContain('data-appointment-fallback="true"');expect(html).toContain('display:inline-block');expect(html).toContain('If the button does not open');
 expect((html.match(/href="https:\/\/auricwell.com\/itsco\/guardian/g)||[])).toHaveLength(2);
});
it('cancellation and buffered notices render appointment buttons and fallback links',()=>{
 const appointment={id:44,startAt:'2030-01-02 20:00:00',sourceTimezone:'America/Denver',status:'canceled_by_provider',businessType:'mental_health'};
 const facts={clientFacingReason:'Schedule change',followUpAction:'none',urgent:true};
 const cancellation=buildCancellationNotification(appointment,facts,{portalUrl:current});
 expect(cancellation.html).toContain('data-appointment-action="primary"');expect(cancellation.html).toContain('data-appointment-fallback="true"');
 const result=buildScheduleNoticeMessage([{appointment,payload:{eventType:'canceled',facts},cancellation,portalUrl:current}],current);
 expect(result.html).toContain('data-appointment-action="primary"');expect(result.html).toContain('data-appointment-fallback="true"');expect(result.text).toContain(current);
});
