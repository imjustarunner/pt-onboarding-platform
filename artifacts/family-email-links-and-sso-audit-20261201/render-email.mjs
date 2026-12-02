import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.env.SKIP_DB_CONNECT='1';
const [{buildCancellationNotification},{clinicalFamilyPortalContent},{renderPortalEmail},{standardizeEmailButtons},{buildMimeMessage},db,clinical]=await Promise.all([
 import('../../backend/src/services/appointmentCancellationNotification.service.js'),
 import('../../backend/src/utils/familyPortalLinks.js'),
 import('../../backend/src/services/portalEmailBranding.service.js'),
 import('../../backend/src/utils/emailActionButton.js'),
 import('../../backend/src/services/unifiedEmail/mime.js'),
 import('../../backend/src/config/database.js'),import('../../backend/src/config/clinicalDatabase.js')
]);
try {
 const appointment={id:44,startAt:'2030-01-02 20:00:00',sourceTimezone:'America/Denver',businessType:'mental_health',status:'canceled_by_provider'};
 const facts={clientFacingReason:'Provider schedule change',followUpAction:'none'};
 const old='https://app.itsco.health/guardian?panel=appointments&clientId=22&appointmentId=44&serviceId=7';
 const context={clinical:true,portal:{id:2,slug:'itsco'},url:path=>'https://auricwell.com/itsco/'+path};
 const message=clinicalFamilyPortalContent(buildCancellationNotification(appointment,facts,{portalUrl:old}),context);
 const brand={clinical:true,name:'Example Care',displayName:'AuricWell Notifications',replyTo:'support@example.test',products:[]};
 message.html=renderPortalEmail({brand,html:standardizeEmailButtons(message.html)});
 const folder=fileURLToPath(new URL('.',import.meta.url));
 writeFileSync(folder+'cancellation-preview.html',message.html);
 writeFileSync(folder+'cancellation-preview.eml',buildMimeMessage({from:'messages@example.test',replyTo:'messages@example.test',to:'guardian@example.test',subject:message.subject,text:message.text,html:message.html}));
 console.log('Rendered fictional cancellation HTML and MIME using actual portal/email templates.');
} finally {await Promise.all([db.default.end(),clinical.default.end()]);}
